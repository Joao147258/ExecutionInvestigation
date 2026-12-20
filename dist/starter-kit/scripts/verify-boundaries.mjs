#!/usr/bin/env node
/**
 * @fileoverview Verificador estático de fronteiras FMA (`verify-boundaries.mjs`).
 *
 * Wrapper CLI sobre `tools/platform/fma-verifier.mjs`.
 */

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getArgValue, verifyFmaBoundaries } from '../tools/platform/index.mjs';

export function verifyBoundaries(options) {
  return verifyFmaBoundaries(options);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const target = getArgValue(args, '--target') || process.cwd();
  const configPath = getArgValue(args, '--config');
  const res = verifyBoundaries({ target, configPath });
  process.stdout.write(`${JSON.stringify(res, null, 2)}\n`);
  process.exitCode = res.ok ? 0 : 1;
}
