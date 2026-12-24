#!/usr/bin/env node
/**
 * @fileoverview QG-SKILL: Wrapper CLI para o validador estrutural e contratual de skills (`verify-skills.mjs`).
 */

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getArgValue } from '../tools/platform/index.mjs';
import { validateSkills } from '../tools/validation/index.mjs';

/**
 * Executa a verificação estrutural das skills do diretório alvo.
 *
 * @param {{ target: string }} options Parâmetros com diretório raiz do projeto.
 * @returns {object} Relatório estruturado do Quality Gate `QG-SKILL`.
 */
export function verifySkills(options) {
  return validateSkills(options);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const target = getArgValue(args, '--target') || process.cwd();
  const res = verifySkills({ target });
  process.stdout.write(`${JSON.stringify(res, null, 2)}\n`);
  process.exitCode = res.ok ? 0 : 1;
}
