#!/usr/bin/env node
/**
 * @fileoverview Verificador de portabilidade (`verify-portability.mjs`).
 *
 * Wrapper CLI sobre `tools/platform/quality-checks.mjs#checkPortability`.
 */

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkPortability, getArgValue } from '../tools/platform/index.mjs';

export function verifyPortability(options) {
  return checkPortability(options);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const target = getArgValue(args, '--target') || process.cwd();
  const res = verifyPortability({ target });
  process.stdout.write(`${JSON.stringify(res, null, 2)}\n`);
  process.exitCode = res.status === 'PASS' ? 0 : 1;
}
