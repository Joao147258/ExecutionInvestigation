#!/usr/bin/env node
/**
 * @fileoverview QG-CI: Wrapper CLI para o validador de workflows do GitHub Actions (`verify-workflows.mjs`).
 */

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getArgValue } from '../tools/platform/index.mjs';
import { validateWorkflows } from '../tools/validation/index.mjs';

/**
 * Executa a validação de segurança e portabilidade dos workflows de CI no diretório alvo.
 *
 * @param {{ target: string }} options Parâmetros com o diretório raiz alvo.
 * @returns {object} Relatório estruturado do Quality Gate `QG-CI`.
 */
export function verifyWorkflows(options) {
  return validateWorkflows(options);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const target = getArgValue(args, '--target') || process.cwd();
  const res = verifyWorkflows({ target });
  process.stdout.write(`${JSON.stringify(res, null, 2)}\n`);
  process.exitCode = res.ok ? 0 : 1;
}
