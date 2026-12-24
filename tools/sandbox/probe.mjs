/**
 * @fileoverview Sonda de pré-requisitos do host para Docker Sandboxes (`tools/sandbox/probe.mjs`).
 *
 * Opera em modo estritamente somente leitura. Suporta injeção de `probeCmd` e
 * `checkKvm` para testes determinísticos sem depender do hardware do host.
 */

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { checkDaemonStatus } from './daemon.mjs';
import { resolveSbxExecutable } from './resolver.mjs';

function defaultProbeCmd(cmd, args = ['--version']) {
  const res = spawnSync(cmd, args, { encoding: 'utf8', timeout: 4000 });
  if (res.error) {
    return {
      present: false,
      version: null,
      status: res.error.code || 'NOT_FOUND',
    };
  }
  const firstLine = `${res.stdout || ''}\n${res.stderr || ''}`.trim().split(/\r?\n/)[0] || '';
  return {
    present: res.status === 0,
    version: firstLine || null,
    status: res.status === 0 ? 'OK' : `EXIT_${res.status}`,
  };
}

function defaultCheckKvm() {
  if (!fs.existsSync('/dev/kvm')) {
    return { present: false, readable: false, writable: false };
  }
  let readable = false;
  let writable = false;
  try {
    fs.accessSync('/dev/kvm', fs.constants.R_OK);
    readable = true;
  } catch {
    readable = false;
  }
  try {
    fs.accessSync('/dev/kvm', fs.constants.W_OK);
    writable = true;
  } catch {
    writable = false;
  }
  return { present: true, readable, writable };
}

/**
 * Inspeciona OS, arquitetura, Node.js, Git, Docker, Compose, `sbx` e `/dev/kvm`.
 *
 * @param {{ sbxBin?: string, probeCmd?: Function, checkKvm?: Function }} [options]
 * @returns {object}
 */
export function probeSandboxHost(options = {}) {
  const sbxBin = options.sbxBin || 'sbx';
  const probeCmd = options.probeCmd || defaultProbeCmd;
  const checkKvm = options.checkKvm || defaultCheckKvm;

  const platform = options.platform || os.platform();
  const arch = os.arch();
  const node = { present: true, version: process.version };
  const git = probeCmd('git', ['--version']);
  const docker = probeCmd('docker', ['--version']);
  const compose = probeCmd('docker', ['compose', 'version']);
  const sbx = probeCmd(sbxBin, ['--version']);
  const kvm = checkKvm();

  if (platform === 'win32') {
    return {
      ok: false,
      status: 'BLOCKED',
      readiness: 'WSL2_REQUIRED',
      os: { platform, release: os.release(), arch },
      runtimes: { node, git, docker, compose, sbx },
      kvm,
      sbxDaemonReachable: false,
      sbxSignedIn: false,
      missing: ['RUN_INSIDE_WSL2'],
      recommendation: 'Instale o WSL2 (wsl --install -d Ubuntu), clone o repositorio dentro do filesystem Linux do WSL2 (ex.: ~/ExecutionInvestigation) e execute diretamente no terminal Linux do WSL2.',
    };
  }

  let sbxDaemonReachable = false;
  let sbxSignedIn = false;
  if (sbx.present) {
    const lsRes = probeCmd(sbxBin, ['ls']);
    sbxDaemonReachable = lsRes.present;
    if (lsRes.present) {
      sbxSignedIn = true;
    } else if (lsRes.version && !/not signed in|daemon/i.test(lsRes.version)) {
      sbxSignedIn = true;
    }
  }

  let readiness = 'READY';
  const missing = [];
  if (!sbx.present) {
    readiness = 'MISSING_SBX';
    missing.push('SBX_CLI_NOT_INSTALLED');
  } else if (platform === 'linux' && (!kvm.present || !kvm.readable || !kvm.writable)) {
    readiness = 'MISSING_KVM';
    missing.push('KVM_NOT_ACCESSIBLE');
  } else if (!sbxDaemonReachable) {
    readiness = 'DAEMON_OR_AUTH_REQUIRED';
    missing.push('SBX_DAEMON_OR_LOGIN_REQUIRED');
  }

  return {
    ok: readiness === 'READY',
    status: readiness === 'READY' ? 'PASS' : 'BLOCKED',
    readiness,
    os: { platform, release: os.release(), arch },
    runtimes: { node, git, docker, compose, sbx },
    kvm,
    sbxDaemonReachable,
    sbxSignedIn,
    missing,
  };
}

/**
 * Classifica mensagens de erro do SBX em estados operacionais padronizados.
 *
 * @param {string} rawMessage
 * @returns {{ state: string, guidance: string|null }}
 */
export function classifySbxError(rawMessage) {
  const msg = String(rawMessage || '');
  if (!msg.trim()) return { state: 'UNKNOWN', guidance: null };

  if (
    /authentication unavailable/i.test(msg) ||
    /no default account profile set/i.test(msg) ||
    /not authenticated|not signed in|secret not found/i.test(msg)
  ) {
    return {
      state: 'AUTH_REQUIRED',
      guidance: 'Autenticação SBX ausente ou expirada. Execute manualmente `sbx login` com o mesmo usuário da sessão.',
    };
  }
  if (/keychain|secret service|gnome-keyring|credential store|dbus|passphrase/i.test(msg)) {
    return {
      state: 'CREDENTIAL_STORE_UNAVAILABLE',
      guidance: 'Armazenamento de credenciais inacessível no contexto atual; verifique a sessão do usuário e o keyring.',
    };
  }
  if (/daemon.*stopped|not connected|sandboxd\.sock|cannot connect to.*daemon/i.test(msg)) {
    return {
      state: 'DAEMON_STOPPED',
      guidance: 'Daemon sandboxd parado. Inicie de forma não bloqueante com `sbx daemon start --detach`.',
    };
  }
  if (/permission denied|eacces|eperm|\/dev\/kvm/i.test(msg)) {
    return {
      state: 'PERMISSION_DENIED',
      guidance: 'Permissão insuficiente (ex.: acesso a `/dev/kvm` ou diretório de estado). Não execute como root.',
    };
  }
  if (/network|dns|timeout|connection refused|dial tcp/i.test(msg)) {
    return {
      state: 'NETWORK_UNAVAILABLE',
      guidance: 'Falha de comunicação de rede ou política de rede bloqueando o acesso.',
    };
  }
  if (/unsupported version|incompatible version|protocol mismatch/i.test(msg)) {
    return {
      state: 'UNSUPPORTED_VERSION',
      guidance: 'Versão do SBX ou do daemon incompatível.',
    };
  }
  return { state: 'UNKNOWN', guidance: null };
}

function defaultRunCmd(cmd, args, opts = {}) {
  const res = spawnSync(cmd, args, { encoding: 'utf8', timeout: opts.timeoutMs ?? 8000 });
  return {
    status: typeof res.status === 'number' ? res.status : null,
    stdout: res.stdout || '',
    stderr: res.stderr || '',
    error: res.error || null,
    timedOut: Boolean(res.error && res.error.code === 'ETIMEDOUT'),
  };
}

/**
 * Diagnóstico completo e não destrutivo do ambiente SBX (`dev-base sandbox doctor`).
 *
 * @param {{
 *   sbxBin?: string|null,
 *   env?: Record<string, string|undefined>,
 *   privateConfig?: { sbxBin?: string|null }|null,
 *   pathEnv?: string,
 *   homeDir?: string,
 *   uid?: number|null,
 *   platform?: string,
 *   runCmd?: Function,
 *   checkKvm?: Function,
 *   existsSync?: Function,
 *   statSync?: Function,
 *   isExecutable?: Function
 * }} [options]
 */
export function diagnoseSandboxHost(options = {}) {
  const platform = options.platform || os.platform();
  const env = options.env || process.env;
  const homeDir = options.homeDir || env.HOME || os.homedir();
  const runCmd = options.runCmd || defaultRunCmd;
  const checkKvm = options.checkKvm || defaultCheckKvm;
  const existsSync = options.existsSync || ((p) => fs.existsSync(p));

  const resolution = resolveSbxExecutable({
    sbxBin: options.sbxBin,
    env,
    privateConfig: options.privateConfig,
    pathEnv: options.pathEnv,
    homeDir,
    uid: options.uid,
    platform,
    existsSync: options.existsSync,
    statSync: options.statSync,
    isExecutable: options.isExecutable,
  });

  const kvm = checkKvm();
  const credentialStoreDir = homeDir ? path.join(homeDir, '.docker') : null;
  const credentialStoreAccessible = Boolean(credentialStoreDir && existsSync(credentialStoreDir));
  const dockerContexts = (() => {
    const res = runCmd('docker', ['context', 'ls', '--format', '{{.Name}}|{{.Current}}'], { timeoutMs: 4000 });
    if (res.status !== 0) return [];
    return res.stdout
      .split(/\r?\n/)
      .filter(Boolean)
      .map((line) => {
        const [name, current] = line.split('|');
        return { name, current: current === 'true' };
      });
  })();

  if (platform === 'win32') {
    return {
      ok: false,
      status: 'BLOCKED',
      operationalState: 'BLOCKED',
      resolution,
      kvm,
      daemon: { ok: false, running: false, stopped: true },
      auth: { authenticated: false, state: 'UNKNOWN' },
      credentialStoreAccessible,
      dockerContexts,
      recommendations: ['Execute dentro do WSL2 Linux (Ubuntu).'],
    };
  }

  if (resolution.status === 'NOT_INSTALLED') {
    return {
      ok: false,
      status: 'FAIL',
      operationalState: 'NOT_INSTALLED',
      resolution,
      kvm,
      daemon: { ok: false, running: false, stopped: true },
      auth: { authenticated: false, state: 'UNKNOWN' },
      credentialStoreAccessible,
      dockerContexts,
      recommendations: [resolution.recommendation],
    };
  }

  if (resolution.status === 'ROOT_CONTEXT_MISMATCH' || !resolution.executablePath) {
    return {
      ok: false,
      status: 'BLOCKED',
      operationalState: resolution.isRoot ? 'PERMISSION_DENIED' : 'EXECUTABLE_NOT_FOUND',
      resolution,
      kvm,
      daemon: { ok: false, running: false, stopped: true },
      auth: { authenticated: false, state: 'UNKNOWN' },
      credentialStoreAccessible,
      dockerContexts,
      recommendations: [resolution.recommendation].filter(Boolean),
    };
  }

  const sbxBin = resolution.executablePath;
  const versionRes = runCmd(sbxBin, ['--version'], { timeoutMs: 4000 });
  const daemon = checkDaemonStatus({ sbxBin, runCmd, timeoutMs: 5000 });
  const diagRes = runCmd(sbxBin, ['diagnose', '--json', '--no-input'], { timeoutMs: 10000 });
  let diagChecks = [];
  try {
    const parsed = JSON.parse(diagRes.stdout || '{}');
    if (Array.isArray(parsed.checks)) diagChecks = parsed.checks;
  } catch {
    diagChecks = [];
  }

  const authCheck = diagChecks.find((c) => c.id === 'authentication');
  const netPolicyCheck = diagChecks.find((c) => c.id === 'global-network-policy' || /network-policy/i.test(c.id || ''));

  let authenticated = authCheck ? authCheck.status === 'pass' : false;
  let operationalState = 'READY';
  const recommendations = [];

  if (platform === 'linux' && (!kvm.present || !kvm.readable || !kvm.writable)) {
    operationalState = 'PERMISSION_DENIED';
    recommendations.push('Verifique permissões de `/dev/kvm` para o usuário atual (grupo `kvm`).');
  } else if (!daemon.running) {
    const cls = classifySbxError(daemon.raw || daemon.error);
    operationalState = cls.state === 'UNKNOWN' ? 'DAEMON_STOPPED' : cls.state;
    if (cls.guidance) recommendations.push(cls.guidance);
  } else if (authCheck && authCheck.status !== 'pass') {
    const cls = classifySbxError(`${authCheck.message || ''} ${authCheck.detail || ''} ${authCheck.hint || ''}`);
    operationalState = cls.state === 'UNKNOWN' ? 'AUTH_REQUIRED' : cls.state;
    if (cls.guidance) recommendations.push(cls.guidance);
  } else {
    // Sonda não destrutiva adicional (`sbx ls --json --no-input`) para confirmar auth/daemon
    const lsRes = runCmd(sbxBin, ['ls', '--json', '--no-input'], { timeoutMs: 6000 });
    if (lsRes.status !== 0) {
      const cls = classifySbxError(`${lsRes.stderr}\n${lsRes.stdout}`);
      operationalState = cls.state === 'UNKNOWN' ? 'BLOCKED' : cls.state;
      if (cls.guidance) recommendations.push(cls.guidance);
    } else {
      authenticated = true;
    }
  }

  if (resolution.outsidePath) {
    recommendations.push(resolution.recommendation);
  }
  if (netPolicyCheck && netPolicyCheck.status !== 'pass') {
    recommendations.push('Política global de rede SBX não inicializada; configure políticas de rede preferencialmente em nível de laboratório (por sandbox/template).');
  }

  return {
    ok: operationalState === 'READY',
    status: operationalState === 'READY' ? 'PASS' : 'BLOCKED',
    operationalState,
    version: (versionRes.stdout || versionRes.stderr || '').trim() || null,
    resolution,
    kvm,
    daemon,
    auth: {
      authenticated,
      state: authCheck ? authCheck.status : (authenticated ? 'pass' : 'unknown'),
    },
    credentialStoreAccessible,
    dockerContexts,
    diagnosticsSummary: diagChecks.map((c) => ({ id: c.id, status: c.status, message: c.message })),
    recommendations: [...new Set(recommendations)],
  };
}

/**
 * Formata relatório do `diagnoseSandboxHost` para leitura humana no terminal.
 *
 * @param {ReturnType<typeof diagnoseSandboxHost>} report
 * @returns {string}
 */
export function formatSandboxDoctorHuman(report) {
  const lines = [
    `SBX Doctor — Estado: ${report.operationalState} (${report.ok ? 'READY' : 'BLOCKED'})`,
    `Executável: ${report.resolution?.executablePath || 'não encontrado'} [${report.resolution?.status || 'UNKNOWN'}]`,
    `Versão: ${report.version || 'desconhecida'}`,
    `Daemon: ${report.daemon?.running ? 'running' : 'stopped'}`,
    `Autenticação SBX: ${report.auth?.authenticated ? 'authenticated' : 'não autenticada'}`,
    `/dev/kvm: ${report.kvm?.present ? (report.kvm.readable && report.kvm.writable ? 'acessível (R/W)' : 'sem permissão R/W') : 'ausente'}`,
  ];
  if (Array.isArray(report.recommendations) && report.recommendations.length > 0) {
    lines.push('Recomendações:');
    for (const rec of report.recommendations) {
      lines.push(`  - ${rec}`);
    }
  }
  return `${lines.join('\n')}\n`;
}
