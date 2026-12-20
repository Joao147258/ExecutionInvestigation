#!/usr/bin/env node
/**
 * @fileoverview Verificador de integração em projeto consumidor (`verify-integration.mjs`).
 */

import { spawnSync } from 'node:child_process';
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

export function verifyIntegration({ target }) {
  const wsCheck = safeRealpath(target);
  if (!wsCheck.real) {
    return {
      status: 'BLOCKED',
      ok: false,
      target,
      errors: [`WORKSPACE_UNREACHABLE:${wsCheck.status}`],
      warnings: [],
    };
  }

  const root = wsCheck.real;
  const errors = [];
  const warnings = [];

  const manifestPath = path.join(root, MANIFEST_FILENAME);
  if (!fs.existsSync(manifestPath)) {
    errors.push('MISSING_MANIFEST');
  }

  const config = resolveBootstrapConfig({ expectedWorkspaceRoot: root });
  const cfgVal = validateBootstrapConfig(config);
  if (!cfgVal.valid) {
    errors.push(...cfgVal.errors);
  }

  const agentsDir = path.join(root, '.agents');
  const hooksPath = path.join(agentsDir, 'hooks.json');
  if (!fs.existsSync(hooksPath)) {
    errors.push('MISSING_HOOKS_JSON');
  } else {
    try {
      const hooks = JSON.parse(fs.readFileSync(hooksPath, 'utf8'));
      const stop = hooks?.['execution-history-bootstrap']?.Stop;
      if (!Array.isArray(stop) || stop.length === 0) {
        errors.push('MISSING_STOP_HOOK_ENTRY');
      } else {
        const cmd = String(stop[0]?.command || '');
        const scriptToken = cmd.trim().split(/\s+/).find((p) => p.endsWith('.mjs') || p.endsWith('.js'));
        if (!scriptToken || !fs.existsSync(path.resolve(agentsDir, scriptToken))) {
          errors.push('HOOK_HANDLER_MISSING');
        }
      }
    } catch (err) {
      errors.push(`INVALID_HOOKS_JSON:${err.message}`);
    }
  }

  if (config.mirrorEnabled) {
    const gitignorePath = path.join(root, '.gitignore');
    if (!fs.existsSync(gitignorePath)) {
      errors.push('MISSING_GITIGNORE_FOR_LOCAL_MIRROR');
    } else {
      const raw = fs.readFileSync(gitignorePath, 'utf8');
      const hasEntry = raw.split(/\r?\n/).some((l) => l.trim() === 'records/execution-history/' || l.trim() === 'records/execution-history');
      if (!hasEntry) {
        errors.push('GITIGNORE_MISSING_MIRROR_ENTRY');
      }
    }

    const gitCheck = spawnSync('git', ['ls-files', 'records/execution-history'], {
      cwd: root,
      encoding: 'utf8',
    });
    if (gitCheck.status === 0 && gitCheck.stdout.trim().length > 0) {
      errors.push('MIRROR_FILES_TRACKED_IN_GIT');
    }
  }

  return {
    status: errors.length === 0 ? 'PASS' : 'FAIL',
    ok: errors.length === 0,
    target: root,
    mirrorEnabled: config.mirrorEnabled,
    errors,
    warnings,
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const target = getArgValue(args, '--target') || process.cwd();
  const res = verifyIntegration({ target });
  process.stdout.write(`${JSON.stringify(res, null, 2)}\n`);
  process.exitCode = res.status === 'PASS' ? 0 : 1;
}
