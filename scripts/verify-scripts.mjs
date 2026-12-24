#!/usr/bin/env node
/**
 * @fileoverview QG-SCRIPT: Wrapper CLI para o validador de contratos e sintaxe de scripts (`verify-scripts.mjs`).
 */

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getArgValue } from '../tools/platform/index.mjs';
import { validateScripts } from '../tools/validation/index.mjs';

/**
 * Executa a validação contratual e sintática dos scripts no diretório alvo.
 *
 * @param {{ target: string, strict?: boolean }} options Parâmetros com alvo e modo estrito opcional.
 * @returns {object} Relatório estruturado do Quality Gate `QG-SCRIPT`.
 */
export function verifyScripts(options) {
  return validateScripts(options);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const target = getArgValue(args, '--target') || process.cwd();
  const res = verifyScripts({ target, strict: args.includes('--strict') });
  process.stdout.write(`${JSON.stringify(res, null, 2)}\n`);
  process.exitCode = res.ok ? 0 : 1;
}
