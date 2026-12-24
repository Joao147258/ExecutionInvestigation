#!/usr/bin/env node
/**
 * @fileoverview QG-INLINE: Wrapper CLI para o validador de documentação inline (`verify-inline-docs.mjs`).
 */

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getArgValue } from '../tools/platform/index.mjs';
import { validateInlineDocumentation } from '../tools/validation/index.mjs';

/**
 * Executa a verificação de documentação inline sobre o diretório alvo.
 *
 * @param {{ target: string, strict?: boolean }} options Parâmetros com alvo e modo estrito opcional.
 * @returns {object} Relatório estruturado do Quality Gate `QG-INLINE`.
 */
export function verifyInlineDocs(options) {
  return validateInlineDocumentation(options);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const target = getArgValue(args, '--target') || process.cwd();
  const res = verifyInlineDocs({ target, strict: args.includes('--strict') });
  process.stdout.write(`${JSON.stringify(res, null, 2)}\n`);
  process.exitCode = res.ok ? 0 : 1;
}
