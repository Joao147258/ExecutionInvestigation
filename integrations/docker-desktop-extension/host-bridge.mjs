/**
 * @fileoverview Ponte segura e restrita por allowlist entre a extensão opcional
 * do Docker Desktop (v0.3.0) e a CLI `bin/dev-base.mjs`.
 *
 * Controles:
 * - Allowlist explícita de 28 operações com metadados (`effect`, `mode`, `requiresConfirmation`, `timeoutMs`).
 * - Negociação de versão de contrato (`CONTRACT_VERSION = '2.0'`, compatível com `'1.0'` e `'2.0'`).
 * - Confinamento real de caminhos (`assertConfinedPath` contra raízes autorizadas + checagem de symlink).
 * - Suporte a templates parametrizados (`--params-file` confinado a `.local/laboratories/` e `--param`).
 * - Truncamento seguro que preserva JSON válido (`sliceUtf8Safe`).
 * - Sanitização de diagnósticos e erros.
 */

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sanitizeDiagnostic } from '../../tools/execution-history/index.mjs';
import {
  assertConfinedPath,
  safeRealpath,
  validateSafeId,
  validateSafeSlug,
} from '../../tools/platform/index.mjs';
import { readProjectCatalog } from '../../tools/projects/index.mjs';
import { runGovernanceSummary } from '../../tools/validation/index.mjs';
import {
  CONTRACT_VERSION,
  DEFAULT_MAX_OUTPUT_BYTES,
  DEVELOPMENT_WAVES,
  isContractVersionCompatible,
  mergeWaveObservations,
  OPERATION_CATALOG,
  SUPPORTED_CONTRACT_VERSIONS,
  WAVE_STATUS,
} from '../engineering-ui/index.mjs';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const DEV_BASE_BIN = path.join(REPO_ROOT, 'bin', 'dev-base.mjs');
const VERIFY_ALL_BIN = path.join(REPO_ROOT, 'scripts', 'verify-all.mjs');

export { CONTRACT_VERSION, DEFAULT_MAX_OUTPUT_BYTES, SUPPORTED_CONTRACT_VERSIONS };
export const BRIDGE_VERSION = '0.3.0';

function sliceUtf8Safe(str, maxBytes) {
  const buf = Buffer.from(String(str || ''), 'utf8');
  if (buf.length <= maxBytes) return String(str || '');
  let end = maxBytes;
  while (end > 0 && (buf[end] & 0xc0) === 0x80) {
    end -= 1;
  }
  return buf.subarray(0, end).toString('utf8');
}

function validateNameArg(val) {
  return validateSafeId(val);
}

function validateTemplateArg(val) {
  const str = String(val || '').trim();
  if (!str || !/^[a-z0-9][a-z0-9-]{1,48}$/.test(str)) {
    throw new Error(`INVALID_TEMPLATE:${str}`);
  }
  return validateSafeSlug(str);
}

function getAuthorizedRoots() {
  const roots = [safeRealpath(REPO_ROOT).real || REPO_ROOT];
  try {
    const cat = readProjectCatalog();
    for (const proj of cat?.projects || []) {
      if (proj?.path) {
        const real = safeRealpath(proj.path).real || path.resolve(proj.path);
        if (!roots.includes(real)) roots.push(real);
      }
    }
  } catch {
    // Catálogo opcional; mantém REPO_ROOT
  }
  return roots;
}

export function validateTarget(val, authorizedRoots = getAuthorizedRoots()) {
  if (typeof val !== 'string' || !val.trim() || /[;&|`$<>\0\r\n]/.test(val) || val.includes('..')) {
    throw new Error('INVALID_TARGET_PATH');
  }
  const candidate = path.isAbsolute(val) ? val : path.resolve(REPO_ROOT, val);
  for (const root of authorizedRoots) {
    try {
      return assertConfinedPath(root, candidate);
    } catch (err) {
      if (String(err?.message || '').startsWith('SYMLINK_ESCAPE_BLOCKED')) {
        throw err;
      }
    }
  }
  throw new Error('TARGET_OUTSIDE_AUTHORIZED_ROOTS');
}

function getAuthorizedLabParamsRoots() {
  if (process.env.IE_AUTHORIZED_LAB_PARAMS_ROOT) {
    return [path.resolve(process.env.IE_AUTHORIZED_LAB_PARAMS_ROOT)];
  }
  return [
    path.join(REPO_ROOT, '.local', 'laboratories'),
    path.join(os.homedir(), '.ambiente', 'laboratories'),
  ];
}

export function validateParamsFile(val) {
  if (typeof val !== 'string' || !val.trim() || /[;&|`$<>\0\r\n]/.test(val) || val.includes('..')) {
    throw new Error('INVALID_PARAMS_FILE');
  }
  if (!val.trim().endsWith('.json')) {
    throw new Error('PARAMS_FILE_MUST_BE_JSON');
  }
  const roots = getAuthorizedLabParamsRoots();
  for (const baseRoot of roots) {
    try {
      return assertConfinedPath(baseRoot, val.trim());
    } catch (err) {
      if (String(err?.message || '').startsWith('SYMLINK_ESCAPE_BLOCKED')) {
        throw err;
      }
    }
  }
  throw new Error('PARAMS_FILE_OUTSIDE_AUTHORIZED_ROOTS');
}

function validateTemplateParams(params) {
  if (!params || typeof params !== 'object' || Array.isArray(params)) return [];
  const pairs = [];
  for (const [k, v] of Object.entries(params)) {
    if (!/^[A-Z0-9_]{1,64}$/.test(k)) {
      throw new Error(`INVALID_PARAM_KEY:${k}`);
    }
    const valStr = String(v ?? '');
    if (/[;&|`$<>\0\r\n]/.test(valStr) || valStr.includes('..')) {
      throw new Error(`INVALID_PARAM_VALUE:${k}`);
    }
    pairs.push('--param', `${k}=${valStr}`);
  }
  return pairs;
}

function clampInt(val, min, max, fallback) {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.trunc(n)));
}

function buildLabPlanOrCreateArgs(subcmd, p, withConfirm = false) {
  const tpl = validateTemplateArg(p?.template);
  const name = validateNameArg(p?.name || tpl);
  const args = ['lab', subcmd, '--target', REPO_ROOT, '--template', tpl, '--name', name];
  if (p?.paramsFile) {
    args.push('--params-file', validateParamsFile(p.paramsFile));
  }
  if (p?.validationProfile) {
    args.push('--validation-profile', validateTemplateArg(p.validationProfile));
  }
  if (p?.params) {
    args.push(...validateTemplateParams(p.params));
  }
  if (withConfirm) args.push('--confirm');
  return args;
}

function specMeta(id, extra) {
  const cat = OPERATION_CATALOG[id];
  return {
    effect: cat?.effect || 'read',
    mode: cat?.legacyMode || 'read',
    requiresConfirmation: Boolean(cat?.requiresConfirmation),
    timeoutMs: cat?.timeoutMs || 10000,
    ...extra,
  };
}

export const ALLOWED_ACTIONS = Object.freeze({
  'host:inventory': specMeta('host:inventory', { build: () => ['machine', 'inventory', '--json'] }),
  'host:doctor': specMeta('host:doctor', { build: () => ['machine', 'doctor', '--json'] }),
  'projects:list': specMeta('projects:list', { build: () => ['projects', 'list', '--json'] }),
  'projects:doctor': specMeta('projects:doctor', { build: (p) => ['projects', 'doctor', '--target', p?.target ? validateTarget(p.target) : REPO_ROOT, '--json'] }),
  'sandbox:doctor': specMeta('sandbox:doctor', { build: () => ['sandbox', 'doctor', '--json'] }),
  'sandbox:status': specMeta('sandbox:status', { build: () => ['sandbox', 'status', '--json'] }),
  'sandbox:logs': specMeta('sandbox:logs', { build: (p) => ['sandbox', 'logs', '--tail', String(clampInt(p?.tail, 1, 500, 100))] }),
  'lab:list': specMeta('lab:list', { build: () => ['lab', 'list', '--json'] }),
  'lab:templates': specMeta('lab:templates', { build: (p) => ['lab', 'templates', '--target', p?.target ? validateTarget(p.target) : REPO_ROOT] }),
  'lab:doctor': specMeta('lab:doctor', { build: (p) => ['lab', 'doctor', '--target', p?.target ? validateTarget(p.target) : REPO_ROOT] }),
  'lab:plan': specMeta('lab:plan', { build: (p) => buildLabPlanOrCreateArgs('plan', p, false) }),
  'lab:create': specMeta('lab:create', { build: (p) => buildLabPlanOrCreateArgs('create', p, true) }),
  'lab:inspect': specMeta('lab:inspect', { build: (p) => ['lab', 'inspect', '--name', validateNameArg(p?.name)] }),
  'lab:start': specMeta('lab:start', { build: (p) => ['lab', 'start', '--name', validateNameArg(p?.name)] }),
  'lab:stop': specMeta('lab:stop', { build: (p) => ['lab', 'stop', '--name', validateNameArg(p?.name)] }),
  'lab:verify': specMeta('lab:verify', {
    build: (p) => {
      const args = ['lab', 'verify', '--name', validateNameArg(p?.name), '--target', REPO_ROOT, '--template', validateTemplateArg(p?.template || 'multi-project-merge')];
      if (p?.validationProfile) args.push('--validation-profile', validateTemplateArg(p.validationProfile));
      return args;
    },
  }),
  'lab:logs': specMeta('lab:logs', { build: (p) => ['lab', 'logs', '--name', validateNameArg(p?.name), '--tail', String(clampInt(p?.tail, 1, 500, 100))] }),
  'lab:processes': specMeta('lab:processes', { build: (p) => ['lab', 'processes', '--name', validateNameArg(p?.name)] }),
  'lab:containers': specMeta('lab:containers', { build: (p) => ['lab', 'containers', '--name', validateNameArg(p?.name)] }),
  'lab:open': specMeta('lab:open', {
    build: (p) => {
      const args = ['lab', 'open', '--name', validateNameArg(p?.name)];
      if (p?.project) args.push('--project', validateNameArg(p.project));
      if (p?.agent && /^(antigravity|shell)$/.test(String(p.agent))) args.push('--agent', String(p.agent));
      if (p?.apply === true) args.push('--apply');
      return args;
    },
  }),
  'lab:rm': specMeta('lab:rm', { build: (p) => ['lab', 'rm', '--name', validateNameArg(p?.name), '--confirm'] }),
  'lab:requirements': specMeta('lab:requirements', { build: (p) => ['lab', 'requirements', '--target', p?.target ? validateTarget(p.target) : REPO_ROOT] }),
  'lab:compare': specMeta('lab:compare', {
    build: (p) => ['lab', 'compare', '--host-target', p?.hostTarget ? validateTarget(p.hostTarget) : REPO_ROOT, '--name', validateNameArg(p?.name)],
  }),
  'lab:executions': specMeta('lab:executions', {
    build: (p) => {
      const args = ['lab', 'executions', '--limit', String(clampInt(p?.limit, 1, 200, 50))];
      if (p?.project) args.push('--project', validateNameArg(p.project));
      if (p?.environment && /^(host|ambiente)$/.test(String(p.environment))) args.push('--environment', String(p.environment));
      return args;
    },
  }),
  'lab:experiments': specMeta('lab:experiments', { build: () => ['lab', 'experiments', '--action', 'list'] }),
  'dev:project-baseline': specMeta('dev:project-baseline', { internalHandler: 'baseline', build: () => [] }),
  'dev:waves-status': specMeta('dev:waves-status', { internalHandler: 'waves', build: () => [] }),
  'dev:verify-fast': specMeta('dev:verify-fast', { bin: VERIFY_ALL_BIN, build: () => ['--target', REPO_ROOT, '--profile', 'fast'] }),
  'dev:governance-report': specMeta('dev:governance-report', { internalHandler: 'governance', build: () => [] }),
});

function collectProjectBaseline(repoRoot = REPO_ROOT) {
  let pkg = { name: 'unknown', version: '0.0.0' };
  let fma = null;
  try {
    pkg = JSON.parse(fs.readFileSync(path.join(repoRoot, 'package.json'), 'utf8'));
  } catch { /* ignore */ }
  try {
    fma = JSON.parse(fs.readFileSync(path.join(repoRoot, 'fma.config.json'), 'utf8'));
  } catch { /* ignore */ }

  const gitBranch = spawnSync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { cwd: repoRoot, encoding: 'utf8', timeout: 3000 });
  const gitCommit = spawnSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: repoRoot, encoding: 'utf8', timeout: 3000 });
  const gitStatus = spawnSync('git', ['status', '--porcelain'], { cwd: repoRoot, encoding: 'utf8', timeout: 3000 });
  const dirtyLines = (gitStatus.stdout || '').split(/\r?\n/).filter(Boolean);
  const dirtyPaths = new Set(dirtyLines.map((l) => l.slice(3).trim()));

  const treeNodes = [];
  const addDirNodes = (relBase, defaultLayer, rolePrefix) => {
    const abs = path.join(repoRoot, relBase);
    if (!fs.existsSync(abs)) return;
    for (const entry of fs.readdirSync(abs, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      if (!entry.isDirectory() || entry.name.startsWith('.')) continue;
      const rel = `${relBase}/${entry.name}`;
      const layer = rel === 'tools/platform' ? 'platform' : rel === 'integrations/docker-desktop-extension' ? 'app' : defaultLayer;
      const gitDirty = [...dirtyPaths].some((dp) => dp === rel || dp.startsWith(`${rel}/`));
      treeNodes.push({ path: rel, layer, role: `${rolePrefix}: ${entry.name}`, gitDirty });
    }
  };
  treeNodes.push({ path: 'bin', layer: 'app', role: 'Entrypoints CLI', gitDirty: [...dirtyPaths].some((d) => d.startsWith('bin/')) });
  treeNodes.push({ path: 'scripts', layer: 'app', role: 'Scripts e quality gates', gitDirty: [...dirtyPaths].some((d) => d.startsWith('scripts/')) });
  addDirNodes('tools', 'features', 'Feature');
  addDirNodes('integrations', 'features', 'Integração');

  const localLabProfiles = [];
  const seenLabNames = new Set();
  const labSearchDirs = [
    path.join(repoRoot, '.local', 'laboratories'),
    path.join(os.homedir(), '.ambiente', 'laboratories'),
  ];
  for (const labDir of labSearchDirs) {
    if (!fs.existsSync(labDir)) continue;
    for (const entry of fs.readdirSync(labDir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const paramsPath = path.join(labDir, entry.name, 'parameters.json');
      if (!fs.existsSync(paramsPath)) continue;
      try {
        const parsed = JSON.parse(fs.readFileSync(paramsPath, 'utf8'));
        const labName = validateSafeId(parsed.name || entry.name);
        if (seenLabNames.has(labName)) continue;
        seenLabNames.add(labName);
        localLabProfiles.push({
          name: labName,
          template: String(parsed.template || 'single-repo-development'),
          paramsFile: `${entry.name}/parameters.json`,
        });
      } catch { /* ignora perfil inválido */ }
    }
  }

  return {
    name: pkg.name,
    version: pkg.version,
    platform: `${process.platform} (${process.arch})`,
    nodeVersion: process.version,
    git: {
      branch: (gitBranch.stdout || '').trim() || null,
      commitShort: (gitCommit.stdout || '').trim() || null,
      dirty: dirtyLines.length > 0,
      changedCount: dirtyLines.length,
    },
    fma: fma
      ? {
          profile: fma.profile,
          app: fma.layers?.app || [],
          platform: fma.layers?.platform || [],
          features: (fma.layers?.features || []).map((f) => (typeof f === 'string' ? f : f.name)),
        }
      : null,
    localLabProfiles,
    treeNodes,
  };
}

function collectWavesStatus(repoRoot = REPO_ROOT) {
  const hasOperacaoLimite =
    fs.existsSync(path.join(repoRoot, '.local', 'laboratories', 'operacao-limite-dev', 'parameters.json')) ||
    fs.existsSync(path.join(os.homedir(), '.ambiente', 'laboratories', 'operacao-limite-dev', 'parameters.json'));
  const hasEngineeringUi = fs.existsSync(path.join(repoRoot, 'integrations', 'engineering-ui', 'index.mjs'));
  const hasTreeProject = fs.existsSync(path.join(repoRoot, 'tools', 'tree-project', 'index.mjs'));
  const hasArchitecture = fs.existsSync(path.join(repoRoot, 'tools', 'architecture', 'index.mjs'));
  const hasPipeline = fs.existsSync(path.join(repoRoot, 'tools', 'execution-pipeline', 'index.mjs'));

  const observedMap = {
    'wave-0': {
      status: hasOperacaoLimite ? WAVE_STATUS.IN_PROGRESS : WAVE_STATUS.PLANNED,
      observedChanges: hasOperacaoLimite ? ['Perfil operacao-limite-dev detectado em runtime', 'Templates v1.1 presentes'] : [],
      pending: hasTreeProject ? [] : ['MVP do TreeProject (TP-00..TP-03)'],
    },
    'wave-5': {
      status: hasArchitecture ? WAVE_STATUS.OBSERVED : WAVE_STATUS.PLANNED,
      observedChanges: hasArchitecture ? ['tools/architecture/ presente'] : [],
    },
    'wave-6': {
      status: hasPipeline ? WAVE_STATUS.OBSERVED : WAVE_STATUS.PLANNED,
      observedChanges: hasPipeline ? ['tools/execution-pipeline/ presente'] : [],
    },
    'wave-8': {
      status: hasEngineeringUi ? WAVE_STATUS.IN_PROGRESS : WAVE_STATUS.PLANNED,
      observedChanges: hasEngineeringUi ? ['Engineering UI extraída', 'Catálogo de 28 operações', 'Preview independente'] : [],
      pending: ['Homologação completa'],
    },
  };
  return { waves: mergeWaveObservations(DEVELOPMENT_WAVES, observedMap) };
}

/**
 * Valida e constrói os argumentos permitidos para uma ação da extensão.
 *
 * @param {{ action: string, params?: Record<string, any>, confirmed?: boolean, clientContractVersion?: string }} request
 */
export function buildAllowedHostInvocation(request) {
  if (request?.clientContractVersion !== undefined) {
    const compat = isContractVersionCompatible(request.clientContractVersion);
    if (!compat.compatible) {
      return {
        schemaVersion: CONTRACT_VERSION,
        contractVersion: CONTRACT_VERSION,
        supportedContractVersions: [...SUPPORTED_CONTRACT_VERSIONS],
        bridgeVersion: BRIDGE_VERSION,
        ok: false,
        blocked: true,
        error: compat.reason,
      };
    }
  }

  const action = String(request?.action || '');
  const spec = ALLOWED_ACTIONS[action];
  if (!spec) {
    return {
      schemaVersion: CONTRACT_VERSION,
      contractVersion: CONTRACT_VERSION,
      supportedContractVersions: [...SUPPORTED_CONTRACT_VERSIONS],
      bridgeVersion: BRIDGE_VERSION,
      ok: false,
      blocked: true,
      error: `ACTION_NOT_ALLOWED:${action}`,
    };
  }

  const needsConfirm = spec.requiresConfirmation || (action === 'lab:open' && request?.params?.apply === true);
  if (needsConfirm && request?.confirmed !== true) {
    return {
      schemaVersion: CONTRACT_VERSION,
      contractVersion: CONTRACT_VERSION,
      supportedContractVersions: [...SUPPORTED_CONTRACT_VERSIONS],
      bridgeVersion: BRIDGE_VERSION,
      ok: false,
      blocked: true,
      effect: spec.effect,
      mode: spec.mode,
      error: `CONFIRMATION_REQUIRED:${action}`,
    };
  }

  try {
    const argv = spec.build(request?.params || {});
    return {
      schemaVersion: CONTRACT_VERSION,
      contractVersion: CONTRACT_VERSION,
      supportedContractVersions: [...SUPPORTED_CONTRACT_VERSIONS],
      bridgeVersion: BRIDGE_VERSION,
      ok: true,
      blocked: false,
      action,
      effect: spec.effect,
      mode: spec.mode,
      timeoutMs: spec.timeoutMs,
      internalHandler: spec.internalHandler || null,
      bin: spec.bin || DEV_BASE_BIN,
      argv,
    };
  } catch (err) {
    return {
      schemaVersion: CONTRACT_VERSION,
      contractVersion: CONTRACT_VERSION,
      supportedContractVersions: [...SUPPORTED_CONTRACT_VERSIONS],
      bridgeVersion: BRIDGE_VERSION,
      ok: false,
      blocked: true,
      effect: spec.effect,
      mode: spec.mode,
      error: sanitizeDiagnostic(err),
    };
  }
}

/**
 * Executa uma ação permitida via `dev-base.mjs`, `verify-all.mjs` ou handler interno somente leitura.
 *
 * @param {{ action: string, params?: Record<string, any>, confirmed?: boolean, clientContractVersion?: string }} request
 * @param {{ runCmd?: Function, maxOutputBytes?: number, repoRoot?: string }} [options]
 */
export function invokeExtensionAction(request, options = {}) {
  const startedMs = Date.now();
  const startedAt = new Date(startedMs).toISOString();
  const built = buildAllowedHostInvocation(request);
  if (!built.ok) return built;

  if (built.internalHandler === 'baseline' || built.internalHandler === 'waves' || built.internalHandler === 'governance') {
    const root = options.repoRoot || REPO_ROOT;
    const data =
      built.internalHandler === 'baseline'
        ? collectProjectBaseline(root)
        : built.internalHandler === 'waves'
          ? collectWavesStatus(root)
          : runGovernanceSummary({ target: root, includeMeta: true });
    const finishedMs = Date.now();
    return {
      schemaVersion: CONTRACT_VERSION,
      contractVersion: CONTRACT_VERSION,
      supportedContractVersions: [...SUPPORTED_CONTRACT_VERSIONS],
      bridgeVersion: BRIDGE_VERSION,
      ok: true,
      action: built.action,
      effect: built.effect,
      mode: built.mode,
      startedAt,
      finishedAt: new Date(finishedMs).toISOString(),
      durationMs: Math.max(0, finishedMs - startedMs),
      timestamp: new Date(finishedMs).toISOString(),
      exitCode: 0,
      truncated: false,
      data,
      error: null,
    };
  }

  const maxOutputBytes = options.maxOutputBytes ?? DEFAULT_MAX_OUTPUT_BYTES;
  const runCmd =
    options.runCmd ||
    ((cmd, args) => {
      const res = spawnSync(cmd, args, {
        cwd: REPO_ROOT,
        encoding: 'utf8',
        timeout: built.timeoutMs,
        maxBuffer: Math.max(maxOutputBytes * 4, 2 * 1024 * 1024),
      });
      return {
        status: res.status,
        stdout: res.stdout || '',
        stderr: res.stderr || '',
        error: res.error || null,
        timedOut: Boolean(res.error && res.error.code === 'ETIMEDOUT'),
      };
    });

  const res = runCmd(process.execPath, [built.bin, ...built.argv]);
  const rawStdout = String(res.stdout || '');
  const totalBytes = Buffer.byteLength(rawStdout, 'utf8');
  const truncated = totalBytes > maxOutputBytes;

  let parsed = null;
  let isJson = false;
  try {
    parsed = JSON.parse(rawStdout || '{}');
    isJson = true;
  } catch {
    isJson = false;
  }

  let data;
  if (!truncated) {
    data = isJson ? parsed : { raw: rawStdout.trim() };
  } else if (isJson && parsed && typeof parsed === 'object') {
    data = {
      truncated: true,
      originalBytes: totalBytes,
      keys: Object.keys(parsed),
      ...(parsed.status ? { status: parsed.status } : {}),
      ...(parsed.summary ? { summary: parsed.summary } : {}),
      ...(parsed.gates ? { gates: parsed.gates } : {}),
      preview: sliceUtf8Safe(rawStdout, Math.min(maxOutputBytes, 4096)),
    };
  } else {
    data = { truncated: true, originalBytes: totalBytes, raw: sliceUtf8Safe(rawStdout, maxOutputBytes).trim() };
  }

  const finishedMs = Date.now();
  return {
    schemaVersion: CONTRACT_VERSION,
    contractVersion: CONTRACT_VERSION,
    supportedContractVersions: [...SUPPORTED_CONTRACT_VERSIONS],
    bridgeVersion: BRIDGE_VERSION,
    ok: res.status === 0 && !res.timedOut,
    action: built.action,
    effect: built.effect,
    mode: built.mode,
    startedAt,
    finishedAt: new Date(finishedMs).toISOString(),
    durationMs: Math.max(0, finishedMs - startedMs),
    timestamp: new Date(finishedMs).toISOString(),
    exitCode: res.status,
    truncated,
    data,
    error:
      res.status === 0 && !res.timedOut
        ? null
        : sanitizeDiagnostic(res.timedOut ? 'COMMAND_TIMEOUT' : (res.stderr || parsed?.errors?.join(',') || 'HOST_BRIDGE_ERROR')),
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  let req = {};
  try {
    const rawJson =
      process.argv[2] === '--b64' && process.argv[3]
        ? Buffer.from(process.argv[3], 'base64').toString('utf8')
        : (process.argv[2] || '{}');
    req = JSON.parse(rawJson);
  } catch {
    process.stdout.write(`${JSON.stringify({ schemaVersion: CONTRACT_VERSION, contractVersion: CONTRACT_VERSION, bridgeVersion: BRIDGE_VERSION, ok: false, blocked: true, error: 'INVALID_REQUEST_JSON' })}\n`);
    process.exitCode = 1;
    req = null;
  }
  if (req) {
    const out = invokeExtensionAction(req);
    process.stdout.write(`${JSON.stringify(out)}\n`);
    process.exitCode = out.ok ? 0 : 1;
  }
}
