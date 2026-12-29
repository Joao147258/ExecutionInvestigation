/**
 * @fileoverview Gerenciador declarativo de perfis e validação SBX (`tools/sandbox/manager.mjs`).
 */

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { safeRealpath } from '../platform/index.mjs';
import { probeSandboxHost } from './probe.mjs';

/**
 * Descobre `tools/sandbox/configuration/sbxenv.yaml` e perfis em `tools/sandbox/configuration/profiles/*.sbxenv.yaml`,
 * com fallback para o layout legado `sandbox/` (usado por projetos consumidores do Starter Kit).
 *
 * @param {{ target: string }} options
 */
export function listSandboxProfiles({ target }) {
  const real = safeRealpath(target);
  if (!real.real) {
    return { ok: false, status: 'BLOCKED', errors: [`TARGET_NOT_FOUND:${real.status}`], profiles: [] };
  }
  const root = real.real;
  const canonicalBase = path.join(root, 'tools', 'sandbox', 'configuration', 'sbxenv.yaml');
  const legacyBase = path.join(root, 'sandbox', 'sbxenv.yaml');
  const baseManifest = fs.existsSync(canonicalBase)
    ? canonicalBase
    : (fs.existsSync(legacyBase) ? legacyBase : null);

  const canonicalProfilesDir = path.join(root, 'tools', 'sandbox', 'configuration', 'profiles');
  const legacyProfilesDir = path.join(root, 'sandbox', 'profiles');
  const profilesDir = fs.existsSync(canonicalProfilesDir) ? canonicalProfilesDir : legacyProfilesDir;
  const profiles = [];

  if (fs.existsSync(profilesDir)) {
    for (const name of fs.readdirSync(profilesDir).sort()) {
      if (!name.endsWith('.sbxenv.yaml')) continue;
      profiles.push({
        name: name.replace(/\.sbxenv\.yaml$/, ''),
        path: path.join(profilesDir, name),
      });
    }
  }

  return {
    ok: true,
    status: 'PASS',
    target: root,
    baseManifest,
    profiles,
  };
}

/**
 * Valida estaticamente todos os manifestos `sbxenv.yaml` de `tools/sandbox/configuration/`,
 * `tools/sandbox/examples/` e, por compatibilidade, `sandbox/` e `lab/docker-sandbox/`.
 *
 * @param {{ target: string }} options
 */
export function verifySandboxConfigs({ target }) {
  const real = safeRealpath(target);
  if (!real.real) {
    return { ok: false, status: 'BLOCKED', errors: [`TARGET_NOT_FOUND:${real.status}`] };
  }
  const root = real.real;
  const candidatesSet = new Set();

  const collectYaml = (dir) => {
    if (!fs.existsSync(dir)) return;
    for (const name of fs.readdirSync(dir).sort()) {
      const full = path.join(dir, name);
      const st = fs.lstatSync(full);
      if (st.isDirectory()) collectYaml(full);
      else if (st.isFile() && name.endsWith('sbxenv.yaml')) candidatesSet.add(full);
    }
  };

  collectYaml(path.join(root, 'tools', 'sandbox', 'configuration'));
  collectYaml(path.join(root, 'tools', 'sandbox', 'examples'));
  collectYaml(path.join(root, 'sandbox'));
  collectYaml(path.join(root, 'lab', 'docker-sandbox'));

  const candidates = [...candidatesSet].sort();

  if (candidates.length === 0) {
    return { ok: true, status: 'NOT_APPLICABLE', target: root, checkedFiles: 0, errors: [] };
  }

  const errors = [];
  for (const file of candidates) {
    const rel = path.relative(root, file).split(path.sep).join('/');
    const raw = fs.readFileSync(file, 'utf8');
    const withoutComments = raw.replace(/^\s*#.*$/gm, '');

    if (!/^\s*schemaVersion\s*:/m.test(withoutComments)) {
      errors.push({ file: rel, rule: 'SBX_SCHEMA_VERSION_REQUIRED' });
    }
    if (!/^\s*agent\s*:/m.test(withoutComments)) {
      errors.push({ file: rel, rule: 'SBX_AGENT_REQUIRED' });
    }
    if (/writableEnvFiles\s*:\s*true/i.test(withoutComments)) {
      errors.push({ file: rel, rule: 'SBX_WRITABLE_ENV_FILES_FORBIDDEN' });
    }
    if (/\/var\/run\/docker\.sock/.test(withoutComments)) {
      errors.push({ file: rel, rule: 'SBX_DOCKER_SOCKET_FORBIDDEN' });
    }
    if (/(?:\$HOME|~\/\.ambiente|~\/\.ssh|~\/\.gemini)/.test(withoutComments)) {
      errors.push({ file: rel, rule: 'SBX_SENSITIVE_HOST_MOUNT_FORBIDDEN' });
    }
  }

  return {
    ok: errors.length === 0,
    status: errors.length === 0 ? 'PASS' : 'FAIL',
    target: root,
    checkedFiles: candidates.length,
    errors,
  };
}

/**
 * Executa `sbx env plan` para um perfil (`essential` ou `full`).
 * Nunca retorna `PASS` quando `sbx` está ausente (`BLOCKED`).
 *
 * @param {{ target: string, profile?: string, clone?: boolean, sbxBin?: string, probeCmd?: Function, checkKvm?: Function }} options
 */
export function planSandbox({
  target,
  profile = 'essential',
  clone = false,
  sbxBin = 'sbx',
  probeCmd = null,
  checkKvm = null,
}) {
  const real = safeRealpath(target);
  if (!real.real) {
    return { ok: false, status: 'BLOCKED', command: 'sandbox plan', errors: [`TARGET_NOT_FOUND:${real.status}`] };
  }
  const root = real.real;

  const listRes = listSandboxProfiles({ target: root });
  const prof = listRes.profiles.find((p) => p.name === profile);
  if (!listRes.baseManifest || !prof) {
    return {
      ok: false,
      status: 'FAIL',
      command: 'sandbox plan',
      errors: [`SANDBOX_PROFILE_OR_BASE_MISSING:${profile}`],
    };
  }

  const hostProbe = probeSandboxHost({
    sbxBin,
    probeCmd: probeCmd || undefined,
    checkKvm: checkKvm || undefined,
  });

  if (!hostProbe.runtimes.sbx.present) {
    return {
      ok: false,
      status: 'BLOCKED',
      command: 'sandbox plan',
      profile,
      files: [listRes.baseManifest, prof.path],
      blockReason: 'SBX_CLI_NOT_INSTALLED',
      errors: ['SBX_CLI_NOT_INSTALLED'],
    };
  }

  const args = ['env', 'plan'];
  if (clone) args.push('--clone');
  args.push(listRes.baseManifest, prof.path);

  const res = spawnSync(sbxBin, args, { cwd: root, encoding: 'utf8', timeout: 15000 });
  const ok = res.status === 0;
  return {
    ok,
    status: ok ? 'PASS' : 'FAIL',
    command: 'sandbox plan',
    profile,
    clone: Boolean(clone),
    files: [listRes.baseManifest, prof.path],
    exitCode: res.status,
    stdout: (res.stdout || '').trim(),
    stderr: (res.stderr || '').trim(),
    errors: ok ? [] : [(res.stderr || res.stdout || 'SBX_ENV_PLAN_FAILED').trim()],
  };
}
