#!/usr/bin/env node
/**
 * @fileoverview QG-DOCS: Verificador de documentação e links internos (`verify-docs.mjs`).
 */

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkDocs, getArgValue } from '../tools/platform/index.mjs';

export function verifyDocs(options) {
  return checkDocs(options);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const target = getArgValue(args, '--target') || process.cwd();
  const res = verifyDocs({ target });
  process.stdout.write(`${JSON.stringify(res, null, 2)}\n`);
  process.exitCode = res.ok ? 0 : 1;
}
