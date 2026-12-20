#!/usr/bin/env node
/**
 * @fileoverview Configurador determinístico de `.git/info/exclude` (`setup-local-exclude.mjs`).
 *
 * Uso:
 *   node scripts/setup-local-exclude.mjs --target . --plan
 *   node scripts/setup-local-exclude.mjs --target . --apply [--rule .local/]
 */

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  applyLocalExclude,
  DEFAULT_LOCAL_EXCLUDE_RULES,
  getArgValue,
  getArgValues,
  planLocalExclude,
} from '../tools/platform/index.mjs';

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const target = getArgValue(args, '--target') || process.cwd();
  const apply = args.includes('--apply');
  const customRules = getArgValues(args, '--rule');
  const rules = customRules.length > 0 ? customRules : DEFAULT_LOCAL_EXCLUDE_RULES;

  const res = apply ? applyLocalExclude({ target, rules }) : planLocalExclude({ target, rules });
  process.stdout.write(`${JSON.stringify(res, null, 2)}\n`);
  process.exitCode = res.ok ? 0 : (res.status === 'BLOCKED' ? 2 : 1);
}
