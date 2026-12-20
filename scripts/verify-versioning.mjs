#!/usr/bin/env node
/**
 * @fileoverview QG-VER: Verificador da política de versionamento e privacidade (`verify-versioning.mjs`).
 */

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkVersioningPolicy, getArgValue } from '../tools/platform/index.mjs';

export function verifyVersioning(options) {
  return checkVersioningPolicy(options);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const target = getArgValue(args, '--target') || process.cwd();
  const checkHistory = args.includes('--check-history');
  const checkDist = args.includes('--check-dist');
  const res = verifyVersioning({ target, checkHistory, checkDist });
  process.stdout.write(`${JSON.stringify(res, null, 2)}\n`);
  process.exitCode = res.ok ? 0 : (res.status === 'BLOCKED' ? 2 : 1);
}
