/**
 * @fileoverview Adaptador estruturado do backend SBX (`tools/sandbox/backend.mjs`).
 *
 * Todas as operações utilizam arrays de argumentos validados, `--no-input`,
 * timeouts explícitos e validação estrita de identificadores (sem concatenação de shell).
 * Inclui `createMockSbxBackend` para testes determinísticos sem criar sandboxes reais.
 */

import { spawnSync } from 'node:child_process';
import { validateSafeId } from '../platform/index.mjs';
import { checkDaemonStatus, getDaemonLogs, startDaemonDetached, stopDaemonIfOwned } from './daemon.mjs';
import { diagnoseSandboxHost } from './probe.mjs';

const SBX_BUILTIN_AGENTS = new Set([
  'claude',
  'codex',
  'copilot',
  'cursor',
  'devin',
  'docker-agent',
  'droid',
  'kiro',
  'opencode',
  'shell',
]);

function defaultRunCmd(cmd, args, opts = {}) {
  const res = spawnSync(cmd, args, {
    encoding: 'utf8',
    timeout: opts.timeoutMs ?? 30000,
    input: opts.input,
    maxBuffer: 10 * 1024 * 1024,
  });
  return {
    status: typeof res.status === 'number' ? res.status : null,
    stdout: res.stdout || '',
    stderr: res.stderr || '',
    error: res.error || null,
    timedOut: Boolean(res.error && res.error.code === 'ETIMEDOUT'),
  };
}

function assertSandboxName(name) {
  return validateSafeId(name);
}

function parseJsonSafe(raw) {
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function posixSingleQuote(str) {
  return `'${String(str).replace(/'/g, `'\\''`)}'`;
}

const LOOPBACK_PORT_SPEC_RE = /^(?:127\.0\.0\.1:)?(?:[1-9][0-9]{0,4}:)?[1-9][0-9]{0,4}(?:\/(?:tcp|tcp4))?$/;

function validateLoopbackPortSpec(spec) {
  const s = String(spec || '').trim();
  if (!LOOPBACK_PORT_SPEC_RE.test(s)) {
    throw new Error(`UNSAFE_OR_INVALID_PORT_SPEC:${s}`);
  }
  const withoutProto = s.split('/')[0];
  const parts = withoutProto.split(':').filter((p) => p !== '127.0.0.1');
  for (const p of parts) {
    const port = Number(p);
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      throw new Error(`INVALID_PORT_NUMBER:${p}`);
    }
  }
  return s;
}

/**
 * Cria um backend SBX real parametrizado por `sbxBin` e `runCmd` injetável.
 *
 * @param {{ sbxBin?: string, runCmd?: Function, timeoutMs?: number }} [options]
 */
export function createSbxBackend(options = {}) {
  const sbxBin = options.sbxBin || 'sbx';
  const runCmd = options.runCmd || defaultRunCmd;
  const defaultTimeout = options.timeoutMs ?? 30000;

  const execSbx = (args, opts = {}) => {
    const res = runCmd(sbxBin, ['--no-input', ...args], {
      timeoutMs: opts.timeoutMs ?? defaultTimeout,
      input: opts.input,
    });
    return {
      ok: res.status === 0 && !res.timedOut,
      exitCode: res.status,
      timedOut: Boolean(res.timedOut),
      stdout: res.stdout,
      stderr: res.stderr,
      error: res.error ? res.error.message || res.error.code : null,
    };
  };

  return {
    kind: 'sbx',
    sbxBin,
    diagnose: (opts = {}) => diagnoseSandboxHost({ sbxBin, ...opts }),
    status: (opts = {}) => checkDaemonStatus({ sbxBin, runCmd, timeoutMs: opts.timeoutMs }),
    startDaemon: (opts = {}) => startDaemonDetached({ sbxBin, runCmd, ...opts }),
    stopDaemonIfOwned: (opts = {}) => stopDaemonIfOwned({ sbxBin, runCmd, ...opts }),
    logs: (opts = {}) => getDaemonLogs({ sbxBin, runCmd, ...opts }),

    list: () => {
      const res = execSbx(['ls', '--json']);
      const parsed = parseJsonSafe(res.stdout);
      const sandboxes = Array.isArray(parsed)
        ? parsed
        : Array.isArray(parsed?.sandboxes)
          ? parsed.sandboxes
          : [];
      return { ...res, sandboxes };
    },

    inspect: (name) => {
      const id = assertSandboxName(name);
      const res = execSbx(['inspect', '--json', id]);
      return { ...res, name: id, detail: parseJsonSafe(res.stdout) };
    },

    create: ({ agent, workspace, readOnlyWorkspaces = [], name, cpus, memory, clone, template } = {}) => {
      if (!agent || !/^[a-zA-Z0-9._-]+$/.test(String(agent))) {
        throw new Error('INVALID_SANDBOX_AGENT');
      }
      const sbxAgent = SBX_BUILTIN_AGENTS.has(String(agent)) ? String(agent) : 'shell';
      const args = ['create'];
      if (name) args.push('--name', assertSandboxName(name));
      if (cpus && Number.isInteger(Number(cpus)) && Number(cpus) > 0) args.push('--cpus', String(cpus));
      if (memory && /^[0-9]+[mgMG]$/.test(String(memory))) args.push('--memory', String(memory));
      if (template && typeof template === 'string') args.push('--template', template);
      if (clone) args.push('--clone');
      args.push(sbxAgent);
      if (workspace) args.push(String(workspace));
      for (const roPath of readOnlyWorkspaces || []) {
        if (typeof roPath === 'string' && roPath.trim()) {
          args.push(`${roPath.trim()}:ro`);
        }
      }
      return execSbx(args, { timeoutMs: 120000 });
    },

    start: (name) => {
      const id = assertSandboxName(name);
      // sbx exec com comando no-op garante que a sandbox parada seja iniciada
      return execSbx(['exec', '--no-progress', id, 'true'], { timeoutMs: 60000 });
    },

    stop: (name) => {
      const id = assertSandboxName(name);
      return execSbx(['stop', id]);
    },

    exec: (name, argv, opts = {}) => {
      const id = assertSandboxName(name);
      if (!Array.isArray(argv) || argv.length === 0 || argv.some((a) => typeof a !== 'string')) {
        throw new Error('INVALID_EXEC_ARGV');
      }
      const args = ['exec', '--no-progress'];
      if (opts.interactive) args.push('-i');
      if (opts.workdir) args.push('-w', String(opts.workdir));
      if (opts.user) args.push('-u', String(opts.user));
      args.push(id, ...argv);
      return execSbx(args, opts);
    },

    transferContent: (name, { destPath, content }) => {
      const id = assertSandboxName(name);
      if (typeof destPath !== 'string' || !destPath.startsWith('/')) {
        throw new Error(`INVALID_SANDBOX_DEST_PATH:${destPath}`);
      }
      const dir = destPath.slice(0, destPath.lastIndexOf('/')) || '/';
      const cmd = `mkdir -p ${posixSingleQuote(dir)} && cat > ${posixSingleQuote(destPath)}`;
      return execSbx(['exec', '--no-progress', '-i', id, 'sh', '-c', cmd], {
        input: String(content ?? ''),
        timeoutMs: 30000,
      });
    },

    copyFileToSandbox: (name, { srcPath, destPath }) => {
      const id = assertSandboxName(name);
      if (typeof srcPath !== 'string' || !srcPath.trim()) {
        throw new Error(`INVALID_SANDBOX_SRC_PATH:${srcPath}`);
      }
      if (typeof destPath !== 'string' || !destPath.startsWith('/')) {
        throw new Error(`INVALID_SANDBOX_DEST_PATH:${destPath}`);
      }
      return execSbx(['cp', srcPath, `${id}:${destPath}`], { timeoutMs: 60000 });
    },

    df: () => {
      const res = execSbx(['df', '--json']);
      return { ...res, usage: parseJsonSafe(res.stdout) };
    },

    processes: (name) => {
      const id = assertSandboxName(name);
      const res = execSbx(['exec', '--no-progress', id, 'ps', '-eo', 'pid,ppid,comm,args']);
      return { ...res, name: id, processesText: res.stdout };
    },

    containers: (name) => {
      const id = assertSandboxName(name);
      const res = execSbx(['exec', '--no-progress', id, 'docker', 'ps', '-a', '--format', '{{json .}}']);
      const containers = res.ok
        ? res.stdout
          .split(/\r?\n/)
          .filter(Boolean)
          .map((line) => parseJsonSafe(line))
          .filter(Boolean)
        : [];
      return { ...res, name: id, containers };
    },

    rm: (name) => {
      const id = assertSandboxName(name);
      return execSbx(['rm', id]);
    },

    publishPort: (name, spec) => {
      const id = assertSandboxName(name);
      const validSpec = validateLoopbackPortSpec(spec);
      const res = execSbx(['port', 'publish', id, validSpec, '--json']);
      return { ...res, name: id, spec: validSpec, published: parseJsonSafe(res.stdout) };
    },

    listPorts: (name) => {
      const id = assertSandboxName(name);
      const res = execSbx(['port', 'ls', id, '--json']);
      return { ...res, name: id, ports: parseJsonSafe(res.stdout) };
    },
  };
}

/**
 * Cria um backend simulado em memória para testes sem criar sandboxes reais.
 *
 * @param {object} [fixtures]
 */
export function createMockSbxBackend(fixtures = {}) {
  const sandboxes = new Map((fixtures.sandboxes || []).map((s) => [s.name, { ...s }]));
  const files = new Map();
  const calls = [];
  const execHandler = fixtures.execHandler || null;

  return {
    kind: 'mock-sbx',
    calls,
    files,
    diagnose: () => ({
      ok: true,
      status: 'PASS',
      operationalState: fixtures.operationalState || 'READY',
      ...fixtures.diagnose,
    }),
    status: () => ({
      ok: fixtures.daemonRunning !== false,
      running: fixtures.daemonRunning !== false,
      stopped: fixtures.daemonRunning === false,
      raw: fixtures.daemonRunning === false ? 'Status: stopped' : 'Status: running',
    }),
    startDaemon: () => ({ ok: true, alreadyRunning: true, startedByTool: false, attempts: 0 }),
    stopDaemonIfOwned: () => ({ ok: true, stopped: false, reason: 'NOT_OWNED_BY_TOOL' }),
    logs: (opts = {}) => ({ ok: true, exitCode: 0, tail: opts.tail ?? 100, logs: fixtures.logs || 'mock daemon log\n' }),
    list: () => {
      calls.push({ op: 'list' });
      return { ok: true, exitCode: 0, sandboxes: [...sandboxes.values()] };
    },
    inspect: (name) => {
      const id = assertSandboxName(name);
      calls.push({ op: 'inspect', name: id });
      const sb = sandboxes.get(id) || null;
      return { ok: Boolean(sb), exitCode: sb ? 0 : 1, name: id, detail: sb };
    },
    create: (spec) => {
      const id = assertSandboxName(spec.name);
      calls.push({ op: 'create', spec });
      sandboxes.set(id, { name: id, status: 'running', agent: spec.agent, workspace: spec.workspace });
      return { ok: true, exitCode: 0, stdout: id, stderr: '' };
    },
    start: (name) => {
      const id = assertSandboxName(name);
      calls.push({ op: 'start', name: id });
      const sb = sandboxes.get(id);
      if (sb) sb.status = 'running';
      return { ok: Boolean(sb), exitCode: sb ? 0 : 1, stdout: '', stderr: sb ? '' : 'NOT_FOUND' };
    },
    stop: (name) => {
      const id = assertSandboxName(name);
      calls.push({ op: 'stop', name: id });
      const sb = sandboxes.get(id);
      if (sb) sb.status = 'stopped';
      return { ok: Boolean(sb), exitCode: sb ? 0 : 1, stdout: '', stderr: sb ? '' : 'NOT_FOUND' };
    },
    exec: (name, argv, opts = {}) => {
      const id = assertSandboxName(name);
      calls.push({ op: 'exec', name: id, argv, opts });
      if (execHandler) return execHandler(id, argv, opts);
      return { ok: true, exitCode: 0, stdout: '', stderr: '' };
    },
    transferContent: (name, { destPath, content }) => {
      const id = assertSandboxName(name);
      calls.push({ op: 'transferContent', name: id, destPath, bytes: Buffer.byteLength(String(content ?? '')) });
      files.set(`${id}:${destPath}`, String(content ?? ''));
      return { ok: true, exitCode: 0, stdout: '', stderr: '' };
    },
    copyFileToSandbox: (name, { srcPath, destPath }) => {
      const id = assertSandboxName(name);
      calls.push({ op: 'copyFileToSandbox', name: id, srcPath, destPath });
      files.set(`${id}:${destPath}`, `[bundle:${srcPath}]`);
      return { ok: true, exitCode: 0, stdout: '', stderr: '' };
    },
    df: () => ({ ok: true, exitCode: 0, usage: fixtures.df || { totalBytes: 0 } }),
    processes: (name) => ({ ok: true, exitCode: 0, name: assertSandboxName(name), processesText: fixtures.processesText || 'PID COMMAND\n1 init\n' }),
    containers: (name) => ({ ok: true, exitCode: 0, name: assertSandboxName(name), containers: fixtures.containers || [] }),
    rm: (name) => {
      const id = assertSandboxName(name);
      calls.push({ op: 'rm', name: id });
      const existed = sandboxes.delete(id);
      return { ok: existed, exitCode: existed ? 0 : 1, stdout: '', stderr: existed ? '' : 'NOT_FOUND' };
    },
    publishPort: (name, spec) => {
      const id = assertSandboxName(name);
      const validSpec = validateLoopbackPortSpec(spec);
      calls.push({ op: 'publishPort', name: id, spec: validSpec });
      return { ok: true, exitCode: 0, name: id, spec: validSpec, published: { spec: validSpec } };
    },
    listPorts: (name) => {
      const id = assertSandboxName(name);
      calls.push({ op: 'listPorts', name: id });
      return { ok: true, exitCode: 0, name: id, ports: [] };
    },
  };
}
