/**
 * @fileoverview Configuração e resolução de executáveis para o launcher `ambiente` (`tools/launcher/config.mjs`).
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const DEFAULT_CONFIG_RELATIVE = path.join('.ambiente', 'config', 'launcher.json');

/**
 * Expande prefixo `~` ou `~/` para o diretório home informado.
 *
 * @param {string} targetPath
 * @param {string} [homeDir]
 * @returns {string}
 */
export function expandHome(targetPath, homeDir = os.homedir()) {
  if (typeof targetPath !== 'string') return '';
  if (targetPath === '~') return homeDir;
  if (targetPath.startsWith('~/') || targetPath.startsWith('~\\')) {
    return path.join(homeDir, targetPath.slice(2));
  }
  return targetPath;
}

function isExecutableFile(candidatePath) {
  try {
    const st = fs.statSync(candidatePath);
    if (!st.isFile()) return false;
    fs.accessSync(candidatePath, fs.constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

/**
 * Resolve um binário a partir de caminho explícito, `PATH` ou `~/.local/bin`.
 *
 * @param {string} binarySpec
 * @param {{ env?: NodeJS.ProcessEnv, homeDir?: string }} [options]
 * @returns {{ found: boolean, path: string | null }}
 */
export function resolveBinary(binarySpec, { env = process.env, homeDir = os.homedir() } = {}) {
  if (typeof binarySpec !== 'string' || binarySpec.trim().length === 0) {
    return { found: false, path: null };
  }

  const expanded = expandHome(binarySpec.trim(), homeDir);
  if (expanded.includes('/') || expanded.includes('\\')) {
    const resolved = path.resolve(expanded);
    return isExecutableFile(resolved) ? { found: true, path: resolved } : { found: false, path: null };
  }

  const pathEntries = (env.PATH || '').split(path.delimiter).filter(Boolean);
  for (const entry of pathEntries) {
    const candidate = path.join(entry, expanded);
    if (isExecutableFile(candidate)) {
      return { found: true, path: candidate };
    }
  }

  const localBinCandidate = path.join(homeDir, '.local', 'bin', expanded);
  if (isExecutableFile(localBinCandidate)) {
    return { found: true, path: localBinCandidate };
  }

  return { found: false, path: null };
}

/**
 * Resolve o caminho do arquivo de configuração do launcher.
 *
 * Ordem de precedência: argumento explícito -> `AMBIENTE_LAUNCHER_CONFIG` -> `~/.ambiente/config/launcher.json`.
 *
 * @param {{ configPath?: string | null, env?: NodeJS.ProcessEnv, homeDir?: string }} [options]
 * @returns {string}
 */
export function resolveConfigPath({ configPath = null, env = process.env, homeDir = os.homedir() } = {}) {
  if (configPath && String(configPath).trim().length > 0) {
    return path.resolve(expandHome(String(configPath).trim(), homeDir));
  }
  const envPath = env.AMBIENTE_LAUNCHER_CONFIG;
  if (envPath && envPath.trim().length > 0) {
    return path.resolve(expandHome(envPath.trim(), homeDir));
  }
  return path.resolve(path.join(homeDir, DEFAULT_CONFIG_RELATIVE));
}

/**
 * Carrega e normaliza o manifesto de configuração do launcher.
 *
 * @param {{ configPath?: string | null, env?: NodeJS.ProcessEnv, homeDir?: string }} [options]
 * @returns {{ ok: boolean, configPath: string, config?: object, errors: string[] }}
 */
export function loadLauncherConfig({ configPath = null, env = process.env, homeDir = os.homedir() } = {}) {
  const resolvedPath = resolveConfigPath({ configPath, env, homeDir });
  if (!fs.existsSync(resolvedPath)) {
    return {
      ok: false,
      configPath: resolvedPath,
      errors: [`LAUNCHER_CONFIG_NOT_FOUND:${resolvedPath}`],
    };
  }

  let raw;
  try {
    raw = JSON.parse(fs.readFileSync(resolvedPath, 'utf8'));
  } catch (err) {
    return {
      ok: false,
      configPath: resolvedPath,
      errors: [`LAUNCHER_CONFIG_INVALID_JSON:${err instanceof Error ? err.message : String(err)}`],
    };
  }

  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {
      ok: false,
      configPath: resolvedPath,
      errors: ['LAUNCHER_CONFIG_INVALID_SCHEMA:expected object'],
    };
  }

  if (typeof raw.investigationExecuteRoot !== 'string' || raw.investigationExecuteRoot.trim().length === 0) {
    return {
      ok: false,
      configPath: resolvedPath,
      errors: ['LAUNCHER_CONFIG_MISSING_FIELD:investigationExecuteRoot'],
    };
  }

  const normalizePath = (val) => path.resolve(expandHome(val.trim(), homeDir));

  const addDirs = Array.isArray(raw.addDirs)
    ? raw.addDirs
        .filter((item) => typeof item === 'string' && item.trim().length > 0)
        .map(normalizePath)
    : [];

  const referenceFiles = Array.isArray(raw.referenceFiles)
    ? raw.referenceFiles
        .filter((item) => typeof item === 'string' && item.trim().length > 0)
        .map(normalizePath)
    : [];

  const privateCliPath =
    typeof raw.privateCliPath === 'string' && raw.privateCliPath.trim().length > 0
      ? normalizePath(raw.privateCliPath)
      : path.resolve(path.join(homeDir, '.ambiente', 'bin', 'ambiente.mjs'));

  let profiles = null;
  if (raw.profiles !== undefined) {
    if (!raw.profiles || typeof raw.profiles !== 'object' || Array.isArray(raw.profiles)) {
      return {
        ok: false,
        configPath: resolvedPath,
        errors: ['LAUNCHER_CONFIG_INVALID_SCHEMA:profiles'],
      };
    }
    profiles = {};
    for (const [pName, pDirs] of Object.entries(raw.profiles)) {
      if (!Array.isArray(pDirs) || pDirs.some((item) => typeof item !== 'string' || item.trim().length === 0)) {
        return {
          ok: false,
          configPath: resolvedPath,
          errors: [`LAUNCHER_CONFIG_INVALID_SCHEMA:profiles.${pName}`],
        };
      }
      profiles[pName] = pDirs.map(normalizePath);
    }
  }

  let forbiddenPaths = [];
  if (raw.forbiddenPaths !== undefined) {
    if (!Array.isArray(raw.forbiddenPaths) || raw.forbiddenPaths.some((item) => typeof item !== 'string' || item.trim().length === 0)) {
      return {
        ok: false,
        configPath: resolvedPath,
        errors: ['LAUNCHER_CONFIG_INVALID_SCHEMA:forbiddenPaths'],
      };
    }
    forbiddenPaths = raw.forbiddenPaths.map(normalizePath);
  }

  const instructionFile =
    typeof raw.instructionFile === 'string' && raw.instructionFile.trim().length > 0
      ? normalizePath(raw.instructionFile)
      : null;

  const agyBinary =
    typeof raw.agyBinary === 'string' && raw.agyBinary.trim().length > 0
      ? raw.agyBinary.trim()
      : 'agy';

  return {
    ok: true,
    configPath: resolvedPath,
    config: {
      schemaVersion: typeof raw.schemaVersion === 'string' ? raw.schemaVersion : '1.0',
      investigationExecuteRoot: normalizePath(raw.investigationExecuteRoot),
      privateCliPath,
      agyBinary,
      instructionFile,
      addDirs,
      profiles,
      forbiddenPaths,
      referenceFiles,
    },
    errors: [],
  };
}

/**
 * Resolve caminho real de forma segura mesmo quando o alvo ainda não existe no disco.
 *
 * @param {string} targetPath
 * @returns {{ ok: boolean, real?: string, error?: string }}
 */
export function resolveCanonicalPathSafe(targetPath) {
  const abs = path.resolve(targetPath);
  try {
    return { ok: true, real: fs.realpathSync(abs) };
  } catch (err) {
    if (err && err.code !== 'ENOENT') {
      return { ok: false, error: `PATH_RESOLUTION_ERROR:${err.code || err.message}` };
    }
  }

  let cursor = abs;
  const suffix = [];
  while (true) {
    const parent = path.dirname(cursor);
    suffix.unshift(path.basename(cursor));
    if (parent === cursor) {
      return { ok: true, real: abs };
    }
    try {
      const realParent = fs.realpathSync(parent);
      return { ok: true, real: path.join(realParent, ...suffix) };
    } catch (err) {
      if (err && err.code !== 'ENOENT') {
        return { ok: false, error: `PATH_RESOLUTION_ERROR:${err.code || err.message}` };
      }
      cursor = parent;
    }
  }
}

function isSameOrInsidePath(childReal, parentReal) {
  const rel = path.relative(parentReal, childReal);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

/**
 * Resolve a lista de diretórios do perfil solicitado, sem fallback para perfis mais amplos.
 *
 * @param {object} config
 * @param {string | null} [profileName]
 * @returns {{ ok: boolean, profile: string, dirs?: string[], error?: string }}
 */
export function resolveLauncherProfile(config, profileName = null) {
  const profiles = config?.profiles || null;
  if (profileName !== null && profileName !== undefined) {
    if (!profiles || !Object.hasOwn(profiles, profileName)) {
      return { ok: false, profile: profileName, error: `LAUNCHER_PROFILE_NOT_FOUND:${profileName}` };
    }
    return { ok: true, profile: profileName, dirs: profiles[profileName] };
  }
  if (profiles) {
    if (Object.hasOwn(profiles, 'default')) {
      return { ok: true, profile: 'default', dirs: profiles.default };
    }
    if (Object.hasOwn(profiles, 'minimal')) {
      return { ok: true, profile: 'minimal', dirs: profiles.minimal };
    }
  }
  return { ok: true, profile: 'default', dirs: Array.isArray(config?.addDirs) ? config.addDirs : [] };
}

/**
 * Valida que nem a raiz da sessão nem os diretórios adicionais expõem caminhos proibidos.
 *
 * @param {{ rootDir: string, candidateDirs: string[], forbiddenPaths: string[] }} options
 * @returns {{ ok: boolean, errors: string[] }}
 */
export function checkForbiddenPaths({ rootDir, candidateDirs = [], forbiddenPaths = [] }) {
  if (!Array.isArray(forbiddenPaths) || forbiddenPaths.length === 0) {
    return { ok: true, errors: [] };
  }

  const errors = [];
  const resolvedForbidden = [];
  for (const fp of forbiddenPaths) {
    const res = resolveCanonicalPathSafe(fp);
    if (!res.ok || !res.real) {
      errors.push(`LAUNCHER_FORBIDDEN_PATH_UNRESOLVABLE:${fp}`);
      continue;
    }
    resolvedForbidden.push({ raw: fp, real: res.real });
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }

  for (const candidate of [rootDir, ...candidateDirs]) {
    const candRes = resolveCanonicalPathSafe(candidate);
    if (!candRes.ok || !candRes.real) {
      errors.push(`LAUNCHER_CANDIDATE_PATH_UNRESOLVABLE:${candidate}`);
      continue;
    }
    for (const fb of resolvedForbidden) {
      if (isSameOrInsidePath(candRes.real, fb.real) || isSameOrInsidePath(fb.real, candRes.real)) {
        errors.push(`LAUNCHER_FORBIDDEN_PATH_BLOCKED:${candidate}`);
        break;
      }
    }
  }

  return { ok: errors.length === 0, errors };
}
