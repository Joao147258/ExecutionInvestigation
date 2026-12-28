/**
 * @fileoverview Resolvedor de perfis públicos e privados de laboratórios (`tools/labs/profile-resolver.mjs`).
 */

import fs from 'node:fs';
import path from 'node:path';
import { assertConfinedPath, safeRealpath, validateSafeSlug } from '../platform/index.mjs';

const PERSONAL_PATH_PATTERN = /(?:\/home\/[a-zA-Z0-9._-]+\/|\/Users\/[a-zA-Z0-9._-]+\/|C:\\Users\\)/;

function loadJsonFile(filePath) {
  try {
    return { ok: true, data: JSON.parse(fs.readFileSync(filePath, 'utf8')) };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

const ALLOWED_COMMANDLOCAL_SCOPES = new Set(['sandbox', 'host']);

function resolveProfileSubpath(category, scope) {
  if (category === 'configurations' || category === 'validation') {
    return { ok: true, subpath: [category] };
  }
  if (category === 'commandlocals') {
    const normalizedScope = scope || 'sandbox';
    if (!ALLOWED_COMMANDLOCAL_SCOPES.has(normalizedScope)) {
      return { ok: false, error: `INVALID_COMMANDLOCAL_SCOPE:${normalizedScope}` };
    }
    return { ok: true, subpath: ['commandlocals', normalizedScope] };
  }
  return { ok: false, error: `INVALID_PROFILE_CATEGORY:${category}` };
}

function resolveSingleProfile({ baseDir, category, scope = null, id, privateFile }) {
  const safeId = validateSafeSlug(id, '');
  if (!safeId || safeId !== id) {
    return { ok: false, error: `INVALID_PROFILE_ID:${category}:${id}` };
  }

  const subpathRes = resolveProfileSubpath(category, scope);
  if (!subpathRes.ok) {
    return { ok: false, error: subpathRes.error };
  }

  const canonicalRoot = path.join(baseDir, 'tools', 'labs', 'templates', 'shared', 'profiles', ...subpathRes.subpath);
  const legacyRoot = path.join(baseDir, 'templates', 'labs', 'profiles', ...subpathRes.subpath);
  const publicRoot = fs.existsSync(canonicalRoot) ? canonicalRoot : legacyRoot;
  if (fs.existsSync(publicRoot)) {
    let candidate;
    try {
      candidate = assertConfinedPath(publicRoot, `${safeId}.profile.json`);
    } catch (err) {
      return { ok: false, error: `UNSAFE_PROFILE_PATH:${category}:${safeId}:${err.message}` };
    }
    if (fs.existsSync(candidate)) {
      const loaded = loadJsonFile(candidate);
      if (!loaded.ok) return { ok: false, error: `INVALID_PROFILE_JSON:${category}:${safeId}:${loaded.error}` };
      if (PERSONAL_PATH_PATTERN.test(JSON.stringify(loaded.data))) {
        return { ok: false, error: `PERSONAL_PATH_IN_PUBLIC_PROFILE:${category}:${safeId}` };
      }
      return { ok: true, source: 'public', profile: loaded.data };
    }
  }

  if (privateFile && fs.existsSync(privateFile)) {
    const loaded = loadJsonFile(privateFile);
    if (!loaded.ok) return { ok: false, error: `INVALID_PRIVATE_PROFILE_JSON:${category}:${safeId}:${loaded.error}` };
    if (loaded.data?.id === safeId) {
      return { ok: true, source: 'private', profile: loaded.data };
    }
  }

  return { ok: false, error: `PROFILE_NOT_FOUND:${category}:${safeId}` };
}

/**
 * Resolve perfis de configuração, CommandLocals e validação para um laboratório.
 *
 * @param {{
 *   target: string,
 *   privateProfileDir?: string|null,
 *   configurationProfiles?: string[],
 *   commandLocalProfiles?: string[],
 *   commandLocalScope?: 'sandbox'|'host',
 *   validationProfile?: string|null
 * }} options
 */
export function resolveLabProfiles({
  target,
  privateProfileDir = null,
  configurationProfiles = [],
  commandLocalProfiles = [],
  commandLocalScope = 'sandbox',
  validationProfile = null,
}) {
  const realTarget = safeRealpath(target);
  if (!realTarget.real) {
    return {
      ok: false,
      errors: [`TARGET_NOT_FOUND:${realTarget.status}`],
      warnings: [],
      configurations: [],
      commands: [],
      validationCommands: [],
      profileIds: { configurations: [], commandLocals: [], validation: null },
    };
  }

  const errors = [];
  const warnings = [];
  const configurations = [];
  const commands = [];
  const validationCommands = [];

  const privConfigFile = privateProfileDir ? path.join(privateProfileDir, 'configurations.profile.json') : null;
  const privCmdFile = privateProfileDir ? path.join(privateProfileDir, 'commandlocals.profile.json') : null;

  for (const id of configurationProfiles) {
    const res = resolveSingleProfile({
      baseDir: realTarget.real,
      category: 'configurations',
      id,
      privateFile: privConfigFile,
    });
    if (!res.ok) errors.push(res.error);
    else configurations.push(res.profile);
  }

  for (const id of commandLocalProfiles) {
    const res = resolveSingleProfile({
      baseDir: realTarget.real,
      category: 'commandlocals',
      scope: commandLocalScope,
      id,
      privateFile: privCmdFile,
    });
    if (!res.ok) {
      errors.push(res.error);
      continue;
    }
    if (Array.isArray(res.profile.commands)) {
      commands.push(...res.profile.commands);
    }
  }

  if (validationProfile) {
    const res = resolveSingleProfile({
      baseDir: realTarget.real,
      category: 'validation',
      id: validationProfile,
      privateFile: null,
    });
    if (!res.ok) errors.push(res.error);
    else if (Array.isArray(res.profile.validationCommands)) {
      validationCommands.push(...res.profile.validationCommands);
    }
  }

  return {
    ok: errors.length === 0,
    errors: [...new Set(errors)],
    warnings,
    configurations,
    commands,
    validationCommands,
    profileIds: {
      configurations: [...configurationProfiles],
      commandLocals: [...commandLocalProfiles],
      validation: validationProfile || null,
    },
  };
}
