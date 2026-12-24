#!/usr/bin/env node
/**
 * @fileoverview QG-META: Wrapper CLI para metaverificação determinística dos validadores (`verify-meta.mjs`).
 */

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runMetaverification } from '../tools/validation/index.mjs';

/**
 * Executa a suíte de metaverificação determinística sobre fixtures sintéticas.
 *
 * @returns {object} Relatório estruturado do Quality Gate `QG-META`.
 */
export function verifyMeta() {
  return runMetaverification();
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const res = verifyMeta();
  process.stdout.write(`${JSON.stringify(res, null, 2)}\n`);
  process.exitCode = res.ok ? 0 : 1;
}
