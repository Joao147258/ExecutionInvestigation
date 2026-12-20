#!/usr/bin/env node
/**
 * @fileoverview QG-PUB: Verificador de prontidão para publicação no GitHub (`verify-publication.mjs`).
 */

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkPublication, getArgValue } from '../tools/platform/index.mjs';

export function verifyPublication(options) {
  return checkPublication(options);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const target = getArgValue(args, '--target') || process.cwd();
  const res = verifyPublication({ target });
  process.stdout.write(`${JSON.stringify(res, null, 2)}\n`);
  process.exitCode = res.ok ? 0 : 1;
}
