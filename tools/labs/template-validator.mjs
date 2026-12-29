/**
 * @fileoverview Descoberta e validação tipada de templates de laboratórios (`tools/labs/templates/<unit>/<unit>.lab.json`).
 */

import fs from 'node:fs';
import path from 'node:path';
import { safeRealpath, validateSafeSlug } from '../platform/index.mjs';
import { validateRuntimeContract } from './runtime-bootstrap.mjs';

const FORBIDDEN_MOUNT_PATTERN = /(?:\$HOME|~\/\.ambiente|~\/\.ssh|~\/\.gemini|\/var\/run\/docker\.sock)/i;
const PERSONAL_PATH_PATTERN = /(?:\/home\/[a-zA-Z0-9._-]+\/|\/Users\/[a-zA-Z0-9._-]+\/|C:\\Users\\)/;
const SHELL_META_PATTERN = /[;&|`$<>]/;

/**
 * Lista templates públicos em `<target>/tools/labs/templates/<unit>/<unit>.lab.json`,
 * com fallback para `<target>/templates/labs/definitions/<unit>.lab.json`.
 *
 * @param {{ target: string }} options
 */
export function listLabTemplates({ target }) {
  const real = safeRealpath(target);
  if (!real.real) {
    return { ok: false, status: 'BLOCKED', errors: [`TARGET_NOT_FOUND:${real.status}`], templates: [] };
  }

  const canonicalRoot = path.join(real.real, 'tools', 'labs', 'templates');
  const legacyDir = path.join(real.real, 'templates', 'labs', 'definitions');
  const candidateFiles = [];

  if (fs.existsSync(canonicalRoot)) {
    for (const entry of fs.readdirSync(canonicalRoot).sort()) {
      if (entry === 'shared') continue;
      const unitDir = path.join(canonicalRoot, entry);
      if (!fs.statSync(unitDir).isDirectory()) continue;
      for (const name of fs.readdirSync(unitDir).sort()) {
        if (name.endsWith('.lab.json')) {
          candidateFiles.push(path.join(unitDir, name));
        }
      }
    }
  } else if (fs.existsSync(legacyDir)) {
    for (const name of fs.readdirSync(legacyDir).sort()) {
      if (name.endsWith('.lab.json')) {
        candidateFiles.push(path.join(legacyDir, name));
      }
    }
  } else {
    return { ok: true, status: 'PASS', target: real.real, templatesDir: canonicalRoot, templates: [] };
  }

  const templates = [];
  for (const full of candidateFiles) {
    const name = path.basename(full);
    let parsed = null;
    try {
      parsed = JSON.parse(fs.readFileSync(full, 'utf8'));
    } catch {
      parsed = null;
    }
    templates.push({
      id: parsed?.id || name.replace(/\.lab\.json$/, ''),
      name: parsed?.name || name,
      path: full,
      validJson: Boolean(parsed),
    });
  }

  return {
    ok: true,
    status: 'PASS',
    target: real.real,
    templatesDir: fs.existsSync(canonicalRoot) ? canonicalRoot : legacyDir,
    templates,
  };
}

/**
 * Valida estruturalmente e quanto à segurança um objeto de template de laboratório.
 *
 * @param {any} template
 * @returns {{ ok: boolean, errors: string[], warnings: string[] }}
 */
export function validateLabTemplate(template) {
  const errors = [];
  const warnings = [];

  if (!template || typeof template !== 'object' || Array.isArray(template)) {
    return { ok: false, errors: ['TEMPLATE_NOT_OBJECT'], warnings };
  }

  if (template.schemaVersion !== '1.0' && template.schemaVersion !== '1.1') {
    errors.push('INVALID_SCHEMA_VERSION');
  }

  const idStr = typeof template.id === 'string' ? template.id.trim() : '';
  if (!idStr || !/^[a-z0-9][a-z0-9-]{1,48}$/.test(idStr)) {
    errors.push('INVALID_TEMPLATE_ID');
  }

  if (typeof template.name !== 'string' || template.name.trim().length < 2) {
    errors.push('TEMPLATE_NAME_REQUIRED');
  }

  const backendType = template.backend?.type;
  if (backendType !== 'sbx' && backendType !== 'mock') {
    errors.push('INVALID_BACKEND_TYPE');
  }

  const agentType = template.agent?.type;
  if (agentType !== 'antigravity' && agentType !== 'shell') {
    errors.push('INVALID_AGENT_TYPE');
  }

  if (template.agent?.inheritHostGlobals === true) {
    errors.push('INHERIT_HOST_GLOBALS_FORBIDDEN');
  }

  if (!Array.isArray(template.repositories) || template.repositories.length === 0) {
    errors.push('REPOSITORIES_REQUIRED');
  } else {
    const repoIds = new Set();
    for (const repo of template.repositories) {
      const rIdStr = typeof repo?.id === 'string' ? repo.id.trim() : '';
      if (!rIdStr || !/^[a-z0-9][a-z0-9-]{1,48}$/.test(rIdStr)) errors.push(`INVALID_REPO_ID:${repo?.id}`);
      else repoIds.add(validateSafeSlug(rIdStr));

      if (!['primary', 'consumer', 'reference'].includes(repo?.role)) {
        errors.push(`INVALID_REPO_ROLE:${repo?.id}`);
      }
      if (typeof repo?.source !== 'string' || !repo.source.trim()) {
        errors.push(`MISSING_REPO_SOURCE:${repo?.id}`);
      } else if (PERSONAL_PATH_PATTERN.test(repo.source)) {
        errors.push(`PERSONAL_PATH_IN_TEMPLATE:${repo?.id}`);
      }
      if (typeof repo?.destSubdir !== 'string' || repo.destSubdir.includes('..') || path.isAbsolute(repo.destSubdir)) {
        errors.push(`UNSAFE_REPO_DEST_SUBDIR:${repo?.id}`);
      }
    }

    if (Array.isArray(template.merges)) {
      for (const m of template.merges) {
        if (!repoIds.has(m?.targetRepoId)) {
          errors.push(`UNKNOWN_MERGE_TARGET:${m?.targetRepoId}`);
        }
        if (typeof m?.sourceRef !== 'string' || !m.sourceRef.trim()) {
          errors.push(`MISSING_MERGE_SOURCE_REF:${m?.targetRepoId}`);
        }
      }
    }
  }

  if (template.transferPolicy) {
    if (template.transferPolicy.writableEnvFiles === true) {
      errors.push('WRITABLE_ENV_FILES_FORBIDDEN');
    }
    if (template.transferPolicy.excludeSecrets === false) {
      errors.push('EXCLUDE_SECRETS_REQUIRED');
    }
    if (Array.isArray(template.transferPolicy.allowlist)) {
      for (const item of template.transferPolicy.allowlist) {
        const s = String(item || '');
        if (FORBIDDEN_MOUNT_PATTERN.test(s) || PERSONAL_PATH_PATTERN.test(s)) {
          errors.push(`FORBIDDEN_TRANSFER_ENTRY:${s}`);
        }
      }
    }
  }

  if (Array.isArray(template.validationCommands)) {
    for (const cmd of template.validationCommands) {
      if (!Array.isArray(cmd?.argv) || cmd.argv.length === 0) {
        errors.push(`INVALID_VALIDATION_ARGV:${cmd?.id || 'unknown'}`);
        continue;
      }
      for (const arg of cmd.argv) {
        if (typeof arg !== 'string' || SHELL_META_PATTERN.test(arg)) {
          errors.push(`UNSAFE_VALIDATION_ARG:${cmd?.id || 'unknown'}`);
        }
      }
    }
  }

  if (template.configuration) {
    if (template.configuration.inheritHostCredentials === true) {
      errors.push('INHERIT_HOST_CREDENTIALS_FORBIDDEN');
    }
    if (template.configuration.inheritHostPermissions === true) {
      errors.push('INHERIT_HOST_PERMISSIONS_FORBIDDEN');
    }
    if (template.configuration.inheritHostSessions === true) {
      errors.push('INHERIT_HOST_SESSIONS_FORBIDDEN');
    }
  }

  if (template.commandLocals) {
    if (template.commandLocals.inheritHostCommands === true) {
      errors.push('INHERIT_HOST_COMMANDS_FORBIDDEN');
    }
    if (template.commandLocals.installationScope && template.commandLocals.installationScope !== 'sandbox-user') {
      errors.push('INVALID_COMMANDLOCAL_SCOPE');
    }
  }

  if (template.runtime !== undefined) {
    const rtVal = validateRuntimeContract(template.runtime);
    if (!rtVal.ok) {
      errors.push(...rtVal.errors);
    }
  }

  if (!template.persistencePolicy || typeof template.persistencePolicy.ephemeral !== 'boolean') {
    errors.push('PERSISTENCE_POLICY_REQUIRED');
  }

  const serialized = JSON.stringify(template);
  if (FORBIDDEN_MOUNT_PATTERN.test(serialized)) {
    errors.push('FORBIDDEN_HOST_MOUNT_REFERENCE');
  }
  if (PERSONAL_PATH_PATTERN.test(serialized)) {
    errors.push('PERSONAL_PATH_DETECTED_IN_TEMPLATE');
  }

  return {
    ok: errors.length === 0,
    errors: [...new Set(errors)],
    warnings,
  };
}

/**
 * Carrega e valida um arquivo `.lab.json`.
 *
 * @param {string} filePath
 */
export function loadLabTemplate(filePath) {
  const real = safeRealpath(filePath);
  if (!real.real) {
    return { ok: false, status: 'BLOCKED', errors: [`TEMPLATE_NOT_FOUND:${real.status}`], template: null };
  }
  let parsed;
  try {
    parsed = JSON.parse(fs.readFileSync(real.real, 'utf8'));
  } catch (err) {
    return { ok: false, status: 'FAIL', errors: [`INVALID_TEMPLATE_JSON:${err.message}`], template: null };
  }
  const validation = validateLabTemplate(parsed);
  return {
    ok: validation.ok,
    status: validation.ok ? 'PASS' : 'FAIL',
    path: real.real,
    template: parsed,
    errors: validation.errors,
    warnings: validation.warnings,
  };
}

/**
 * Estado 2: Valida parâmetros privados tipados (`parameters.json` / `--param`).
 *
 * @param {any} paramsSpec
 * @returns {{ ok: boolean, errors: string[], warnings: string[] }}
 */
export function validatePrivateParams(paramsSpec) {
  const errors = [];
  const warnings = [];
  if (!paramsSpec || typeof paramsSpec !== 'object' || Array.isArray(paramsSpec)) {
    return { ok: false, errors: ['PRIVATE_PARAMS_NOT_OBJECT'], warnings };
  }

  if (paramsSpec.name !== undefined) {
    const n = String(paramsSpec.name || '').trim();
    if (!/^[a-z0-9][a-z0-9-]{1,48}$/.test(n)) errors.push('INVALID_PRIVATE_LAB_NAME');
  }

  if (paramsSpec.template !== undefined && (typeof paramsSpec.template !== 'string' || !paramsSpec.template.trim())) {
    errors.push('INVALID_PRIVATE_TEMPLATE_REF');
  }

  const params = paramsSpec.parameters && typeof paramsSpec.parameters === 'object' ? paramsSpec.parameters : paramsSpec;
  for (const [key, val] of Object.entries(params)) {
    if (key === 'resourceOverrides' || key === 'labStateRoot' || key === 'template' || key === 'name') continue;
    if (Array.isArray(val)) {
      for (const item of val) {
        if (typeof item !== 'string' || !item.trim() || FORBIDDEN_MOUNT_PATTERN.test(item)) {
          errors.push(`INVALID_PARAM_ARRAY_ITEM:${key}`);
        }
      }
    } else if (val !== undefined && val !== null && typeof val !== 'string' && typeof val !== 'number' && typeof val !== 'boolean') {
      errors.push(`INVALID_PARAM_TYPE:${key}`);
    } else if (typeof val === 'string' && FORBIDDEN_MOUNT_PATTERN.test(val)) {
      errors.push(`FORBIDDEN_HOST_MOUNT_IN_PARAM:${key}`);
    }
  }

  if (paramsSpec.resourceOverrides) {
    const ro = paramsSpec.resourceOverrides;
    if (ro.cpus !== undefined && (!Number.isInteger(ro.cpus) || ro.cpus < 1 || ro.cpus > 64)) {
      errors.push('INVALID_RESOURCE_CPUS');
    }
    if (ro.memory !== undefined && (typeof ro.memory !== 'string' || !/^[0-9]+[mgMG]$/.test(ro.memory))) {
      errors.push('INVALID_RESOURCE_MEMORY');
    }
  }

  return { ok: errors.length === 0, errors: [...new Set(errors)], warnings };
}

/**
 * Estado 3: Valida manifesto efetivo já resolvido em memória (após interpolação).
 *
 * @param {any} effective
 * @returns {{ ok: boolean, errors: string[], warnings: string[] }}
 */
export function validateEffectiveManifest(effective) {
  const errors = [];
  const warnings = [];
  if (!effective || typeof effective !== 'object' || Array.isArray(effective)) {
    return { ok: false, errors: ['EFFECTIVE_MANIFEST_NOT_OBJECT'], warnings };
  }

  const scan = JSON.stringify(effective);
  if (/\$\{[A-Z0-9_]+\}/.test(scan)) {
    errors.push('UNRESOLVED_PLACEHOLDERS_IN_EFFECTIVE_MANIFEST');
  }

  if (effective.agent?.inheritHostGlobals === true) errors.push('INHERIT_HOST_GLOBALS_FORBIDDEN');
  if (effective.configuration?.inheritHostCredentials === true) errors.push('INHERIT_HOST_CREDENTIALS_FORBIDDEN');
  if (effective.configuration?.inheritHostPermissions === true) errors.push('INHERIT_HOST_PERMISSIONS_FORBIDDEN');
  if (effective.configuration?.inheritHostSessions === true) errors.push('INHERIT_HOST_SESSIONS_FORBIDDEN');
  if (effective.commandLocals?.inheritHostCommands === true) errors.push('INHERIT_HOST_COMMANDS_FORBIDDEN');
  if (effective.transferPolicy?.writableEnvFiles === true) errors.push('WRITABLE_ENV_FILES_FORBIDDEN');
  if (effective.transferPolicy?.excludeSecrets === false) errors.push('EXCLUDE_SECRETS_REQUIRED');

  if (effective.configuration?.profiles !== undefined && !Array.isArray(effective.configuration.profiles)) {
    errors.push('EFFECTIVE_CONFIGURATION_PROFILES_MUST_BE_ARRAY');
  }
  if (effective.commandLocals?.profiles !== undefined && !Array.isArray(effective.commandLocals.profiles)) {
    errors.push('EFFECTIVE_COMMANDLOCAL_PROFILES_MUST_BE_ARRAY');
  }

  if (Array.isArray(effective.validationCommands)) {
    for (const cmd of effective.validationCommands) {
      if (!Array.isArray(cmd?.argv) || cmd.argv.length === 0) {
        errors.push(`INVALID_VALIDATION_ARGV:${cmd?.id || 'unknown'}`);
        continue;
      }
      for (const arg of cmd.argv) {
        if (typeof arg !== 'string' || SHELL_META_PATTERN.test(arg)) {
          errors.push(`UNSAFE_VALIDATION_ARG:${cmd?.id || 'unknown'}`);
        }
      }
    }
  }

  return { ok: errors.length === 0, errors: [...new Set(errors)], warnings };
}
