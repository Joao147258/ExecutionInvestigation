#!/usr/bin/env node
/**
 * @fileoverview Wrapper CLI fino e shim de compatibilidade para o instalador composável do Starter Kit.
 */

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getArgValue } from '../../tools/platform/index.mjs';
import { runStarterKitInit } from '../../tools/starter-kit/index.mjs';

export { runStarterKitInit };

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  let mode = 'plan';
  if (args.includes('--apply')) mode = 'apply';
  else if (args.includes('--update')) mode = 'update';
  else if (args.includes('--remove')) mode = 'remove';
  else if (args.includes('--rollback')) mode = 'rollback';

  const result = runStarterKitInit({
    target: getArgValue(args, '--target') || process.cwd(),
    mode,
    modules: getArgValue(args, '--modules'),
    gitInit: args.includes('--git-init'),
    force: args.includes('--force'),
    sourceRoot: getArgValue(args, '--source'),
    backupDir: getArgValue(args, '--backup-dir'),
    rollbackId: getArgValue(args, '--rollback'),
  });

  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  process.exitCode = result.ok ? 0 : (result.status === 'BLOCKED' ? 2 : 1);
}
