#!/usr/bin/env node
/**
 * @fileoverview Verificador somente leitura de configuração e fronteiras (`verify-config.mjs`).
 *
 * Suporta `execution-history.config.json` (delegando ao motor quando presente,
 * sem import estático no topo) e `dev-base.config.json` (para módulos sem `execution-history`).
 */

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

function getArgValue(args, flag) {
  const idx = args.indexOf(flag);
  if (idx === -1) return null;
  if (args[idx + 1] && !args[idx + 1].startsWith('--')) return args[idx + 1];
  return null;
}

const PERSONAL_PATH_RE = /(?:^|[\s"'=])(?:\/home\/[a-zA-Z0-9._-]+|\/Users\/[a-zA-Z0-9._-]+|C:\\Users\\[a-zA-Z0-9._-]+)/;
const EH_MANIFEST_FILENAME = 'execution-history.config.json';

function safeRealpathLocal(targetPath) {
  try {
    return { real: fs.realpathSync(targetPath), status: 'OK' };
  } catch (err) {
    return { real: null, status: err.code === 'ENOENT' ? 'NOT_FOUND' : (err.code || 'ERROR') };
  }
}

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

export function verifyConfig({ target }) {
  const wsCheck = safeRealpathLocal(target);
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
  const scriptEhConfig = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../tools/execution-history/config.mjs');
  const ehConfigPath = fs.existsSync(localEhConfig) ? localEhConfig : (fs.existsSync(scriptEhConfig) ? scriptEhConfig : null);
  const ehManifestPath = path.join(root, EH_MANIFEST_FILENAME);
  const devBaseRes = validateDevBaseConfig(root);

  if (!ehConfigPath || (!fs.existsSync(ehManifestPath) && devBaseRes.present)) {
    return {
      status: devBaseRes.errors.length === 0 ? 'PASS' : 'FAIL',
      ok: devBaseRes.errors.length === 0,
      target: root,
      manifestPresent: devBaseRes.present,
      errors: devBaseRes.errors,
    };
  }

  const manifestExists = fs.existsSync(ehManifestPath);
  const errors = [...devBaseRes.errors];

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
    projectIdentifier: ehRes.cfg.projectIdentifier,
    mirrorEnabled: ehRes.cfg.mirrorEnabled,
    timezone: ehRes.cfg.timezone,
    errors,
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const target = getArgValue(args, '--target') || process.cwd();
  const res = verifyConfig({ target });
  process.stdout.write(`${JSON.stringify(res, null, 2)}\n`);
  process.exitCode = res.status === 'PASS' ? 0 : 1;
}
