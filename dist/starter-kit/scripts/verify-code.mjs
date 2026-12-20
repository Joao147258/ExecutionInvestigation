#!/usr/bin/env node
/**
 * @fileoverview QG-CODE: Verificador de sintaxe, ShellCheck e TypeScript (`verify-code.mjs`).
 */

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkCode, getArgValue } from '../tools/platform/index.mjs';

export function verifyCode(options) {
  return checkCode(options);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const target = getArgValue(args, '--target') || process.cwd();
  const res = verifyCode({ target });
  process.stdout.write(`${JSON.stringify(res, null, 2)}\n`);
  process.exitCode = res.ok ? 0 : 1;
}
