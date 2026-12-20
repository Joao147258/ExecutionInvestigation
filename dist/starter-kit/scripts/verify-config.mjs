#!/usr/bin/env node
/**
 * @fileoverview Verificador somente leitura de configuração (`verify-config.mjs`).
 *
 * Wrapper CLI sobre `tools/platform/config-verifier.mjs`.
 */

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getArgValue, verifyConfig } from '../tools/platform/index.mjs';

export { verifyConfig };

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const target = getArgValue(args, '--target') || process.cwd();
  const res = verifyConfig({ target });
  process.stdout.write(`${JSON.stringify(res, null, 2)}\n`);
  process.exitCode = res.status === 'PASS' ? 0 : 1;
}
