#!/usr/bin/env node
/**
 * @fileoverview QG-HARN: Verificador portátil de agentes, skills e hooks (`verify-harness.mjs`).
 */

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkHarness, getArgValue } from '../tools/platform/index.mjs';

export function verifyHarness(options) {
  return checkHarness(options);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const target = getArgValue(args, '--target') || process.cwd();
  const res = verifyHarness({ target });
  process.stdout.write(`${JSON.stringify(res, null, 2)}\n`);
  process.exitCode = res.ok ? 0 : 1;
}
