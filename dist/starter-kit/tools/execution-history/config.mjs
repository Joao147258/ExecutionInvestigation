/**
 * @fileoverview Resolução e validação de configurações e fronteiras de armazenamento.
 *
 * Responsabilidade:
 * Centralizar a resolução dinâmica dos diretórios de central privada, espelho local
 * opcional, estado operacional e raízes de fontes autorizadas do provedor, seguindo
 * precedência determinística em 4 níveis:
 *   1. Opções explícitas / flags de CLI
 *   2. Variáveis de ambiente (`EH_*`)
 *   3. Manifesto local (`execution-history.config.json` na raiz do workspace)
 *   4. Derivação determinística a partir do workspace (slug + hash canônico curto)
 *
 * Invariantes:
 * - Nunca depende de `process.cwd()` para resolver a raiz padrão.
 * - `mirrorEnabled` é sempre derivado de `Boolean(mirrorDir)`.
 * - Quando o espelho está desabilitado, `mirrorDir` é estritamente `null`.
 * - Caminhos pessoais ou segredos não devem constar no manifesto distribuído.
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const CORE_VERSION = '0.3.0-native';
export const MANIFEST_FILENAME = 'execution-history.config.json';

const DEFAULT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const PERSONAL_PATH_RE = /(?:^|[\s"'=])(?:\/home\/[a-zA-Z0-9._-]+|\/Users\/[a-zA-Z0-9._-]+|C:\\Users\\[a-zA-Z0-9._-]+)/;

/**
 * @typedef {object} BootstrapConfig
 * @property {string} bootstrapVersion Versão do núcleo.
 * @property {string} provider Identificador do provedor (ex.: `antigravity`).
 * @property {string} projectName Nome legível do projeto.
 * @property {string} projectIdentifier Identificador lógico estável (slug + hash curto).
 * @property {string} directoryKey Chave de diretório do projeto.
 * @property {string} timezone Fuso horário IANA padrão (ex.: `America/Sao_Paulo`).
 * @property {string} expectedWorkspaceRoot Raiz esperada do workspace.
 * @property {string} centralDir Diretório central privado de autoridade das exportações.
 * @property {string|null} mirrorDir Diretório espelho local ignorado pelo Git, ou `null` se desabilitado.
 * @property {boolean} mirrorEnabled Derivado de `Boolean(mirrorDir)`.
 * @property {string} stateDir Diretório privado para registry, locks, pendências e diagnósticos.
 * @property {string[]} allowedSourceRoots Raízes autorizadas para leitura de fontes do provedor.
 * @property {string[]} [configErrors] Erros pré-detectados durante o carregamento do manifesto/opções.
 */

export function canonicalProjectId(realWorkspacePath) {
  const fullHash = crypto.createHash('sha256').update(realWorkspacePath).digest('hex');
  return {
    projectId: fullHash.slice(0, 16),
    fullHash,
  };
}

function slugifyName(rawName) {
  const slug = String(rawName || 'project')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  return slug || 'project';
}

function safeDirectoryKey(rawName, shortHash) {
  const cleaned = String(rawName || 'Project')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return `${cleaned || 'Project'}-${shortHash}`;
}

export function deriveWorkspaceIdentity(workspaceRoot) {
  const resolved = path.resolve(workspaceRoot);
  let canonicalForHash = resolved;
  try {
    canonicalForHash = fs.realpathSync(resolved);
  } catch {
    // Se inacessível no momento, usa o caminho normalizado apenas como fallback determinístico.
  }
  const { projectId } = canonicalProjectId(canonicalForHash);
  const shortHash = projectId.slice(0, 8);
  const baseName = path.basename(resolved) || 'project';
  const slug = slugifyName(baseName);
  return {
    projectName: baseName,
    projectIdentifier: `${slug}-${shortHash}`,
    directoryKey: safeDirectoryKey(baseName, shortHash),
    shortHash,
  };
}

export function ensurePrivateDir(dirPath) {
  fs.mkdirSync(dirPath, { recursive: true, mode: 0o700 });
  try {
    fs.chmodSync(dirPath, 0o700);
  } catch {
    // Ignora em filesystems sem suporte POSIX.
  }
}

export function writeFileRestricted(filePath, data) {
  ensurePrivateDir(path.dirname(filePath));
  fs.writeFileSync(filePath, data, { encoding: 'utf8', mode: 0o600 });
  try {
    fs.chmodSync(filePath, 0o600);
  } catch {
    // Ignora em filesystems sem suporte POSIX.
  }
}

function parseEnvBool(val) {
  if (typeof val !== 'string') return null;
  const v = val.trim().toLowerCase();
  if (v === '1' || v === 'true' || v === 'yes') return true;
  if (v === '0' || v === 'false' || v === 'no') return false;
  return null;
}

function parseAdditionalWorkspaces(explicitVal, envVal) {
  let rawList = [];
  if (Array.isArray(explicitVal)) {
    rawList = explicitVal;
  } else if (typeof envVal === 'string' && envVal.trim().length > 0) {
    const trimmed = envVal.trim();
    if (trimmed.startsWith('[')) {
      try {
        const parsed = JSON.parse(trimmed);
        if (Array.isArray(parsed)) rawList = parsed;
      } catch {
        rawList = trimmed.split(path.delimiter);
      }
    } else {
      rawList = trimmed.split(path.delimiter);
    }
  }
  return rawList
    .filter((item) => typeof item === 'string' && item.trim().length > 0)
    .map((item) => path.resolve(item.trim()));
}

function readLocalManifest(workspaceRoot) {
  const manifestPath = path.join(workspaceRoot, MANIFEST_FILENAME);
  if (!fs.existsSync(manifestPath)) {
    return { exists: false, data: null, error: null, path: manifestPath };
  }
  try {
    const raw = fs.readFileSync(manifestPath, 'utf8');
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { exists: true, data: null, error: 'MANIFEST_NOT_OBJECT', path: manifestPath };
    }
    return { exists: true, data: parsed, error: null, path: manifestPath };
  } catch (err) {
    return { exists: true, data: null, error: `INVALID_MANIFEST_JSON:${err.message}`, path: manifestPath };
  }
}

export function validateBootstrapConfig(config) {
  const errors = [];
  if (!config || typeof config !== 'object' || Array.isArray(config)) {
    return { valid: false, errors: ['CONFIG_NOT_OBJECT'] };
  }

  if (Array.isArray(config.configErrors) && config.configErrors.length > 0) {
    errors.push(...config.configErrors);
  }

  const requiredStrings = [
    'provider',
    'projectName',
    'projectIdentifier',
    'directoryKey',
    'timezone',
    'expectedWorkspaceRoot',
    'centralDir',
    'stateDir',
  ];
  for (const key of requiredStrings) {
    if (typeof config[key] !== 'string' || config[key].trim().length === 0) {
      errors.push(`MISSING_OR_EMPTY_CONFIG_FIELD:${key}`);
    }
  }

  if (config.mirrorDir !== null && (typeof config.mirrorDir !== 'string' || config.mirrorDir.trim().length === 0)) {
    errors.push('INVALID_MIRROR_DIR_TYPE');
  }
  if (typeof config.mirrorEnabled === 'boolean' && config.mirrorEnabled !== Boolean(config.mirrorDir)) {
    errors.push('MIRROR_ENABLED_MISMATCH');
  }
  if (config.allowedAdditionalWorkspaces !== undefined) {
    if (
      !Array.isArray(config.allowedAdditionalWorkspaces) ||
      config.allowedAdditionalWorkspaces.some((item) => typeof item !== 'string' || item.trim().length === 0)
    ) {
      errors.push('INVALID_ALLOWED_ADDITIONAL_WORKSPACES');
    }
  }

  if (errors.length > 0) {
    return { valid: false, errors };
  }

  try {
    new Intl.DateTimeFormat('en-US', { timeZone: config.timezone });
  } catch {
    errors.push(`INVALID_TIMEZONE:${config.timezone}`);
  }

  const central = path.resolve(config.centralDir);
  const mirror = config.mirrorDir ? path.resolve(config.mirrorDir) : null;
  const state = path.resolve(config.stateDir);
  const root = path.resolve(config.expectedWorkspaceRoot);

  if (mirror && central === mirror) {
    errors.push('CENTRAL_AND_MIRROR_MUST_BE_DISTINCT');
  }
  if (central === root || mirror === root || state === root) {
    errors.push('STORAGE_DIR_CANNOT_BE_WORKSPACE_ROOT');
  }
  if (!Array.isArray(config.allowedSourceRoots) || config.allowedSourceRoots.length === 0) {
    errors.push('ALLOWED_SOURCE_ROOTS_REQUIRED');
  }

  return { valid: errors.length === 0, errors };
}

/**
 * Resolve a configuração dinamicamente usando precedência em 4 níveis:
 * 1. `options` (flags de CLI / chamadas programáticas)
 * 2. Variáveis de ambiente (`EH_*`)
 * 3. Manifesto local (`execution-history.config.json`)
 * 4. Derivação determinística a partir do workspace
 *
 * @param {Partial<BootstrapConfig> & { noMirror?: boolean }} [options]
 * @returns {BootstrapConfig}
 */
export function resolveBootstrapConfig(options = {}) {
  const home = os.homedir();
  const xdgDataHome = process.env.XDG_DATA_HOME || path.join(home, '.local', 'share');
  const configErrors = [];

  const expectedWorkspaceRoot = path.resolve(
    options.expectedWorkspaceRoot || process.env.EH_WORKSPACE_ROOT || DEFAULT_ROOT,
  );

  const manifestRes = readLocalManifest(expectedWorkspaceRoot);
  if (manifestRes.error) {
    configErrors.push(manifestRes.error);
  }
  const manifest = manifestRes.data || {};

  for (const field of ['projectName', 'projectIdentifier', 'directoryKey']) {
    if (typeof manifest[field] === 'string' && PERSONAL_PATH_RE.test(manifest[field])) {
      configErrors.push(`PERSONAL_PATH_IN_MANIFEST:${field}`);
    }
  }
  if (typeof manifest.storage?.mirrorRelativeDir === 'string') {
    if (path.isAbsolute(manifest.storage.mirrorRelativeDir) || PERSONAL_PATH_RE.test(manifest.storage.mirrorRelativeDir)) {
      configErrors.push('MANIFEST_MIRROR_RELATIVE_DIR_MUST_BE_RELATIVE');
    }
  }

  const derived = deriveWorkspaceIdentity(expectedWorkspaceRoot);

  const provider = options.provider || process.env.EH_PROVIDER || manifest.provider || 'antigravity';
  const projectName = options.projectName || process.env.EH_PROJECT_NAME || manifest.projectName || derived.projectName;
  const projectIdentifier =
    options.projectIdentifier || process.env.EH_PROJECT_ID || manifest.projectIdentifier || derived.projectIdentifier;
  const directoryKey =
    options.directoryKey || process.env.EH_DIRECTORY_KEY || manifest.directoryKey || derived.directoryKey;
  const timezone = options.timezone || process.env.EH_TIMEZONE || manifest.timezone || 'America/Sao_Paulo';

  const centralDir = path.resolve(
    options.centralDir ||
      process.env.EH_CENTRAL_DIR ||
      path.join(home, 'Documentos', 'ExecutionHistory', directoryKey),
  );

  const stateDir = path.resolve(
    options.stateDir ||
      process.env.EH_STATE_DIR ||
      path.join(xdgDataHome, 'execution-history', projectIdentifier),
  );

  // Resolução explícita do espelho opcional (única fonte de verdade: mirrorDir vs null)
  const hasExplicitNoMirrorOption = options.noMirror === true;
  const hasExplicitMirrorDirOption = options.mirrorDir !== undefined && options.mirrorDir !== null && options.mirrorDir !== '';
  if (hasExplicitNoMirrorOption && hasExplicitMirrorDirOption) {
    configErrors.push('CONFLICTING_MIRROR_OPTIONS');
  }

  const envNoMirror = parseEnvBool(process.env.EH_NO_MIRROR);
  const envMirrorDir = process.env.EH_MIRROR_DIR;
  const manifestMirrorEnabled = manifest.capabilities?.localMirror;
  const manifestMirrorRel = manifest.storage?.mirrorRelativeDir || path.join('records', 'execution-history');

  let mirrorDir = null;
  if (options.mirrorDir === null || hasExplicitNoMirrorOption) {
    mirrorDir = null;
  } else if (hasExplicitMirrorDirOption) {
    mirrorDir = path.resolve(options.mirrorDir);
  } else if (envNoMirror === true) {
    mirrorDir = null;
  } else if (envMirrorDir) {
    mirrorDir = path.resolve(envMirrorDir);
  } else if (manifestMirrorEnabled === false) {
    mirrorDir = null;
  } else {
    mirrorDir = path.resolve(expectedWorkspaceRoot, manifestMirrorRel);
  }

  const mirrorEnabled = Boolean(mirrorDir);

  const allowedSourceRoots = options.allowedSourceRoots
    ? options.allowedSourceRoots.map((r) => path.resolve(r))
    : [path.resolve(process.env.EH_PROVIDER_SOURCE_ROOT || path.join(home, '.gemini', 'antigravity-cli'))];

  const allowedAdditionalWorkspaces = parseAdditionalWorkspaces(
    options.allowedAdditionalWorkspaces,
    process.env.EH_ALLOWED_ADDITIONAL_WORKSPACES,
  );

  return {
    bootstrapVersion: CORE_VERSION,
    provider,
    projectName,
    projectIdentifier,
    directoryKey,
    timezone,
    expectedWorkspaceRoot,
    centralDir,
    mirrorDir,
    mirrorEnabled,
    stateDir,
    allowedSourceRoots,
    allowedAdditionalWorkspaces,
    ...(configErrors.length > 0 ? { configErrors } : {}),
  };
}
