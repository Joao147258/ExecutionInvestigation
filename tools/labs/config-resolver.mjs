/**
 * @fileoverview Resolução de caminhos e separação formal entre template público,
 * parâmetros privados e manifesto efetivo em memória (`tools/labs/config-resolver.mjs`).
 *
 * Precedência:
 * 1. Flags explícitas da CLI (`cliFlags`)
 * 2. Variáveis de ambiente (`env`)
 * 3. Configurações privadas opcionais (`privateConfig`)
 * 4. Padrões determinísticos XDG/FMA (`resolveXdgDirs`)
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { resolveXdgDirs, validateSafeSlug, writeFileAtomic } from '../platform/index.mjs';
import { sanitizeValue } from '../execution-history/index.mjs';

function loadOptionalJson(filePath) {
  if (!filePath || !fs.existsSync(filePath)) return null;
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

function pickFirst(...candidates) {
  for (const c of candidates) {
    if (typeof c === 'string' && c.trim().length > 0) {
      return path.resolve(c.trim());
    }
  }
  return null;
}

/**
 * Resolve caminhos locais opcionais do usuário sem exigir que existam.
 *
 * @param {{
 *   cliFlags?: Record<string, string|undefined>,
 *   env?: Record<string, string|undefined>,
 *   privateConfigPath?: string|null,
 *   privateConfig?: Record<string, any>|null,
 *   homeDir?: string
 * }} [options]
 */
export function resolveLabPaths(options = {}) {
  const cli = options.cliFlags || {};
  const env = options.env || process.env;
  const homeDir = options.homeDir || env.HOME || os.homedir();
  const xdg = resolveXdgDirs(env, homeDir);

  const defaultPrivatePath = path.join(xdg.configHome, 'dev-base', 'labs.private.json');
  const privateConfigPath = pickFirst(cli.privateConfig, env.DEV_BASE_LAB_PRIVATE_CONFIG, options.privateConfigPath, defaultPrivatePath);
  const priv = options.privateConfig || loadOptionalJson(privateConfigPath) || {};

  return {
    precedence: ['cli', 'env', 'privateConfig', 'xdgDefault'],
    privateConfigPresent: Boolean(options.privateConfig || (privateConfigPath && fs.existsSync(privateConfigPath))),
    geminiDir: pickFirst(cli.geminiDir, env.DEV_BASE_GEMINI_DIR, priv.geminiDir, path.join(homeDir, '.gemini')),
    ambienteDir: pickFirst(cli.ambienteDir, env.DEV_BASE_AMBIENTE_DIR, priv.ambienteDir, path.join(homeDir, '.ambiente')),
    agentsDir: pickFirst(cli.agentsDir, env.DEV_BASE_AGENTS_DIR, priv.agentsDir, path.join(homeDir, '.agents')),
    agyBin: pickFirst(cli.agyBin, env.DEV_BASE_AGY_BIN, priv.agyBin, path.join(homeDir, '.local', 'bin', 'agy')),
    sbxBin: pickFirst(cli.sbxBin, env.SBX_BIN, env.DEV_BASE_SBX_BIN, priv.sbxBin),
    reposRoot: pickFirst(cli.reposRoot, env.DEV_BASE_REPOS_ROOT, priv.reposRoot),
    contextDir: pickFirst(cli.contextDir, env.DEV_BASE_LAB_CONTEXT_DIR, priv.contextDir),
    configDir: pickFirst(cli.configDir, env.DEV_BASE_LAB_CONFIG_DIR, priv.configDir, path.join(xdg.configHome, 'dev-base', 'labs')),
    stateDir: pickFirst(cli.stateDir, env.DEV_BASE_LAB_STATE_DIR, priv.stateDir, path.join(xdg.stateHome, 'dev-base', 'labs')),
    labStateRoot: pickFirst(cli.labStateRoot, env.DEV_BASE_LAB_STATE_ROOT, priv.labStateRoot),
  };
}

/**
 * Carrega arquivo JSON de parâmetros privados estritamente em memória.
 *
 * @param {string} filePath
 * @returns {{ ok: boolean, path: string|null, data: object|null, errors: string[] }}
 */
export function loadPrivateParamsFile(filePath) {
  if (!filePath || !fs.existsSync(filePath)) {
    return { ok: false, path: filePath || null, data: null, errors: [`PARAMS_FILE_NOT_FOUND:${filePath || ''}`] };
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { ok: false, path: filePath, data: null, errors: ['PARAMS_FILE_NOT_OBJECT'] };
    }
    return { ok: true, path: path.resolve(filePath), data: parsed, errors: [] };
  } catch (err) {
    return { ok: false, path: filePath, data: null, errors: [`INVALID_PARAMS_FILE_JSON:${err.message}`] };
  }
}

function interpolateValue(val, params) {
  if (typeof val === 'string') {
    const exactMatch = /^\$\{([A-Z0-9_]+)\}$/.exec(val.trim());
    if (exactMatch) {
      const key = exactMatch[1];
      if (Object.prototype.hasOwnProperty.call(params, key) && params[key] != null) {
        return structuredClone(params[key]);
      }
      return val;
    }
    return val.replace(/\$\{([A-Z0-9_]+)\}/g, (full, key) => {
      return Object.prototype.hasOwnProperty.call(params, key) && params[key] != null
        ? String(params[key])
        : full;
    });
  }
  if (Array.isArray(val)) return val.map((item) => interpolateValue(item, params));
  if (val && typeof val === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(val)) {
      out[k] = interpolateValue(v, params);
    }
    return out;
  }
  return val;
}

/**
 * Constrói o manifesto efetivo estritamente em memória (nunca deve ser gravado no host).
 *
 * @param {{
 *   publicTemplate: object,
 *   privateParams?: Record<string, any>,
 *   resourceOverrides?: { cpus?: number, memory?: string }|null,
 *   resolvedPaths: ReturnType<typeof resolveLabPaths>,
 *   labName?: string
 * }} options
 */
export function buildEffectiveManifest({ publicTemplate, privateParams = {}, resourceOverrides = null, resolvedPaths, labName }) {
  const effective = interpolateValue(publicTemplate, privateParams);
  if (resourceOverrides && typeof resourceOverrides === 'object') {
    effective.resources = {
      ...(effective.resources || {}),
      ...(resourceOverrides.cpus !== undefined ? { cpus: resourceOverrides.cpus } : {}),
      ...(resourceOverrides.memory !== undefined ? { memory: resourceOverrides.memory } : {}),
    };
  }
  const unresolvedPlaceholders = [];
  const scan = JSON.stringify(effective);
  const matches = scan.match(/\$\{[A-Z0-9_]+\}/g) || [];
  for (const m of matches) {
    if (!unresolvedPlaceholders.includes(m)) unresolvedPlaceholders.push(m);
  }

  return {
    inMemoryOnly: true,
    labId: labName || effective.id,
    templateId: publicTemplate.id,
    effective,
    resolvedPaths,
    unresolvedPlaceholders,
  };
}

/**
 * Persiste apenas estado operacional mínimo e sanitizado no host (sem manifesto privado).
 *
 * @param {string} stateDir
 * @param {string} labId
 * @param {object} meta
 */
export function persistMinimalLabState(stateDir, labId, meta) {
  const safeId = validateSafeSlug(labId, '');
  if (!safeId || safeId !== labId) {
    throw new Error(`INVALID_LAB_ID:${labId}`);
  }
  fs.mkdirSync(stateDir, { recursive: true, mode: 0o700 });
  const filePath = path.join(stateDir, `${safeId}.state.json`);
  const safeMeta = sanitizeValue(
    {
      schemaVersion: '1.0',
      labId: safeId,
      templateId: meta.templateId || null,
      templateVersion: meta.templateVersion || null,
      projectId: meta.projectId || null,
      configHash: meta.configHash || null,
      backend: meta.backend || 'sbx',
      agent: meta.agent || 'antigravity',
      status: meta.status || 'PLANNED',
      provisioned: meta.provisioned === true,
      hasUnpreservedChanges: meta.hasUnpreservedChanges === true,
      resultExported: meta.resultExported === true,
      updatedAt: meta.updatedAt || new Date().toISOString(),
    },
    { profile: 'external' },
  ).sanitized;

  writeFileAtomic(filePath, `${JSON.stringify(safeMeta, null, 2)}\n`, { mode: 0o600 });
  return filePath;
}

/**
 * Lê o estado operacional mínimo salvo no host (somente leitura).
 *
 * @param {string} stateDir
 */
export function readMinimalLabStates(stateDir) {
  if (!stateDir || !fs.existsSync(stateDir)) return [];
  const items = [];
  for (const name of fs.readdirSync(stateDir).sort()) {
    if (!name.endsWith('.state.json')) continue;
    try {
      items.push(JSON.parse(fs.readFileSync(path.join(stateDir, name), 'utf8')));
    } catch {
      // Ignora estado corrompido
    }
  }
  return items;
}
