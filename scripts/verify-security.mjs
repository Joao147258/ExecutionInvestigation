#!/usr/bin/env node
/**
 * @fileoverview QG-SEC: Verificador de segurança estática (`verify-security.mjs`).
 */

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkSecurity, getArgValue } from '../tools/platform/index.mjs';

export function verifySecurity(options) {
  return checkSecurity(options);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const target = getArgValue(args, '--target') || process.cwd();
  const res = verifySecurity({ target });
  process.stdout.write(`${JSON.stringify(res, null, 2)}\n`);
  process.exitCode = res.ok ? 0 : 1;
}
