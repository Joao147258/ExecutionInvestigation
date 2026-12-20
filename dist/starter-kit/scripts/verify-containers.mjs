#!/usr/bin/env node
/**
 * @fileoverview QG-CONT: Verificador de Dockerfiles, Compose e Sandboxes (`verify-containers.mjs`).
 */

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkContainers, getArgValue } from '../tools/platform/index.mjs';

export function verifyContainers(options) {
  return checkContainers(options);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const target = getArgValue(args, '--target') || process.cwd();
  const res = verifyContainers({ target });
  process.stdout.write(`${JSON.stringify(res, null, 2)}\n`);
  process.exitCode = res.ok ? 0 : 1;
}
