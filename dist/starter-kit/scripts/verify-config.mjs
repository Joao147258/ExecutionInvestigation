#!/usr/bin/env node
/**
 * @fileoverview Verificador somente leitura de configuração e fronteiras (`verify-config.mjs`).
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  MANIFEST_FILENAME,
  resolveBootstrapConfig,
  validateBootstrapConfig,
} from '../tools/execution-history/config.mjs';
import { safeRealpath } from '../tools/execution-history/contracts/types.mjs';

function getArgValue(args, flag) {
  const idx = args.indexOf(flag);
  if (idx === -1) return null;
  if (args[idx + 1] && !args[idx + 1].startsWith('--')) return args[idx + 1];
  return null;
}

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

  const manifestPath = path.join(wsCheck.real, MANIFEST_FILENAME);
  const manifestExists = fs.existsSync(manifestPath);
  const errors = [];

  if (manifestExists) {
    try {
      const parsed = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
      if (parsed.schemaVersion !== '1.0') {
        errors.push(`UNSUPPORTED_SCHEMA_VERSION:${parsed.schemaVersion}`);
      }
    } catch (err) {
      errors.push(`INVALID_MANIFEST_JSON:${err.message}`);
    }
  }

  const config = resolveBootstrapConfig({ expectedWorkspaceRoot: wsCheck.real });
  const val = validateBootstrapConfig(config);
  if (!val.valid) {
    errors.push(...val.errors);
  }

  return {
    status: errors.length === 0 ? 'PASS' : 'FAIL',
    ok: errors.length === 0,
    target: wsCheck.real,
    manifestPresent: manifestExists,
    projectIdentifier: config.projectIdentifier,
    mirrorEnabled: config.mirrorEnabled,
    timezone: config.timezone,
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
