/**
 * @fileoverview Verificador somente leitura de configuração (`config-verifier.mjs`).
 *
 * Suporta `execution-history.config.json` (delegando ao motor quando presente,
 * sem acoplamento estático no topo) e `dev-base.config.json` / `fma.config.json`.
 */

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { safeRealpath } from './fs-safe.mjs';

const PERSONAL_PATH_RE = /(?:^|[\s"'=])(?:\/home\/[a-zA-Z0-9._-]+|\/Users\/[a-zA-Z0-9._-]+|C:\\Users\\[a-zA-Z0-9._-]+)/;
const EH_MANIFEST_FILENAME = 'execution-history.config.json';

function validateDevBaseConfig(root) {
  const cfgPath = path.join(root, 'dev-base.config.json');
  const errors = [];
  if (!fs.existsSync(cfgPath)) {
    return { present: false, valid: true, errors };
  }
  try {
    const raw = fs.readFileSync(cfgPath, 'utf8');
    if (PERSONAL_PATH_RE.test(raw)) {
      errors.push('PERSONAL_PATH_IN_DEV_BASE_CONFIG');
    }
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      errors.push('DEV_BASE_CONFIG_NOT_OBJECT');
    } else {
      if (parsed.schemaVersion !== '1.0') {
        errors.push(`UNSUPPORTED_DEV_BASE_SCHEMA:${parsed.schemaVersion}`);
      }
      if (!Array.isArray(parsed.modules) || parsed.modules.length === 0) {
        errors.push('DEV_BASE_MODULES_REQUIRED');
      }
    }
  } catch (err) {
    errors.push(`INVALID_DEV_BASE_CONFIG_JSON:${err.message}`);
  }
  return { present: true, valid: errors.length === 0, errors };
}

function validateFmaConfigSyntax(root) {
  const fmaPath = path.join(root, 'fma.config.json');
  const errors = [];
  if (!fs.existsSync(fmaPath)) {
    return { present: false, valid: true, errors };
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(fmaPath, 'utf8'));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      errors.push('FMA_CONFIG_NOT_OBJECT');
    } else if (parsed.schemaVersion !== '1.0') {
      errors.push(`UNSUPPORTED_FMA_SCHEMA:${parsed.schemaVersion}`);
    }
  } catch (err) {
    errors.push(`INVALID_FMA_CONFIG_JSON:${err.message}`);
  }
  return { present: true, valid: errors.length === 0, errors };
}

function validateEhConfigSync(ehConfigModulePath, root) {
  const url = pathToFileURL(ehConfigModulePath).href;
  const script = `
    import { resolveBootstrapConfig, validateBootstrapConfig } from ${JSON.stringify(url)};
    const cfg = resolveBootstrapConfig({ expectedWorkspaceRoot: ${JSON.stringify(root)} });
    const val = validateBootstrapConfig(cfg);
    process.stdout.write(JSON.stringify({ cfg, val }));
  `;
  const res = spawnSync(process.execPath, ['--input-type=module', '-e', script], { encoding: 'utf8' });
  if (res.status !== 0) {
    return {
      ok: false,
      errors: [`EH_CONFIG_EVAL_ERROR:${(res.stderr || '').trim()}`],
      cfg: {},
    };
  }
  const parsed = JSON.parse(res.stdout);
  return {
    ok: parsed.val.valid,
    errors: parsed.val.errors || [],
    cfg: parsed.cfg || {},
  };
}

/**
 * Valida manifestos de configuração no diretório alvo em modo somente leitura.
 *
 * @param {{ target: string }} options
 * @returns {object}
 */
export function verifyConfig({ target }) {
  const wsCheck = safeRealpath(target);
  if (!wsCheck.real) {
    return {
      status: 'BLOCKED',
      ok: false,
      target,
      errors: [`WORKSPACE_UNREACHABLE:${wsCheck.status}`],
    };
  }

  const root = wsCheck.real;
  const localEhConfig = path.join(root, 'tools/execution-history/config.mjs');
  const ehConfigPath = fs.existsSync(localEhConfig) ? localEhConfig : null;
  const ehManifestPath = path.join(root, EH_MANIFEST_FILENAME);
  const devBaseRes = validateDevBaseConfig(root);
  const fmaRes = validateFmaConfigSyntax(root);

  const baseErrors = [...devBaseRes.errors, ...fmaRes.errors];

  if (!ehConfigPath || (!fs.existsSync(ehManifestPath) && devBaseRes.present)) {
    return {
      status: baseErrors.length === 0 ? 'PASS' : 'FAIL',
      ok: baseErrors.length === 0,
      target: root,
      manifestPresent: devBaseRes.present,
      devBaseConfigPresent: devBaseRes.present,
      fmaConfigPresent: fmaRes.present,
      errors: baseErrors,
    };
  }

  const manifestExists = fs.existsSync(ehManifestPath);
  const errors = [...baseErrors];

  if (manifestExists) {
    try {
      const parsed = JSON.parse(fs.readFileSync(ehManifestPath, 'utf8'));
      if (parsed.schemaVersion !== '1.0') {
        errors.push(`UNSUPPORTED_SCHEMA_VERSION:${parsed.schemaVersion}`);
      }
    } catch (err) {
      errors.push(`INVALID_MANIFEST_JSON:${err.message}`);
    }
  }

  const ehRes = validateEhConfigSync(ehConfigPath, root);
  if (!ehRes.ok) {
    errors.push(...ehRes.errors);
  }

  return {
    status: errors.length === 0 ? 'PASS' : 'FAIL',
    ok: errors.length === 0,
    target: root,
    manifestPresent: manifestExists,
    devBaseConfigPresent: devBaseRes.present,
    fmaConfigPresent: fmaRes.present,
    projectIdentifier: ehRes.cfg.projectIdentifier,
    mirrorEnabled: ehRes.cfg.mirrorEnabled,
    timezone: ehRes.cfg.timezone,
    errors,
  };
}
