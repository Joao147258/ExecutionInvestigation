#!/usr/bin/env node
/**
 * @fileoverview Wrapper CLI fino para geração determinística de `dist/starter-kit/`.
 */

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CORE_VERSION } from '../tools/execution-history/index.mjs';
import { buildStarterKit as buildStarterKitCore } from '../tools/starter-kit/index.mjs';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST_ROOT = path.join(REPO_ROOT, 'dist', 'starter-kit');

/**
 * Gera `dist/starter-kit/` delegando para `tools/starter-kit/index.mjs`.
 *
 * @param {{ repoRoot?: string, distRoot?: string, coreVersion?: string }} [options] Opções opcionais de build.
 * @returns {{ ok: boolean, distRoot: string, packageVersion: string, coreVersion: string, fileCount: number }} Resumo do build.
 */
export function buildStarterKit(options = {}) {
  return buildStarterKitCore({
    repoRoot: REPO_ROOT,
    distRoot: DIST_ROOT,
    coreVersion: CORE_VERSION,
    ...options,
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const res = buildStarterKit();
  process.stdout.write(`${JSON.stringify(res, null, 2)}\n`);
}
