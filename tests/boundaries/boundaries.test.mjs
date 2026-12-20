/**
 * @fileoverview Testes do verificador estático de fronteiras FMA (`verify-boundaries.mjs`).
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { verifyBoundaries } from '../../scripts/verify-boundaries.mjs';

test('verifyBoundaries passes on valid FMA structure and catches platform/cross-feature violations', () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'eh-fma-bound-'));
  try {
    const appSrc = path.join(base, 'apps/api/src');
    fs.mkdirSync(path.join(appSrc, 'platform'), { recursive: true });
    fs.mkdirSync(path.join(appSrc, 'features/auth'), { recursive: true });
    fs.mkdirSync(path.join(appSrc, 'features/billing'), { recursive: true });

    // Caso limpo: billing importa apenas auth/index.mjs
    fs.writeFileSync(path.join(appSrc, 'platform/logger.mjs'), 'export const log = () => {};\n');
    fs.writeFileSync(path.join(appSrc, 'features/auth/internal.mjs'), 'export const secret = 1;\n');
    fs.writeFileSync(path.join(appSrc, 'features/auth/index.mjs'), 'export { secret } from "./internal.mjs";\n');
    fs.writeFileSync(
      path.join(appSrc, 'features/billing/service.mjs'),
      'import { secret } from "../auth/index.mjs";\nexport const run = () => secret;\n',
    );

    const cleanRes = verifyBoundaries({ target: base });
    assert.equal(cleanRes.status, 'PASS');
    assert.equal(cleanRes.ok, true);
    assert.equal(cleanRes.violations.length, 0);

    // Violação 1: platform importa de features
    fs.writeFileSync(
      path.join(appSrc, 'platform/bad.mjs'),
      'import { secret } from "../features/auth/index.mjs";\nexport const x = secret;\n',
    );
    // Violação 2: billing importa arquivo interno de auth
    fs.writeFileSync(
      path.join(appSrc, 'features/billing/bad.mjs'),
      'import { secret } from "../auth/internal.mjs";\nexport const y = secret;\n',
    );

    const failRes = verifyBoundaries({ target: base });
    assert.equal(failRes.status, 'FAIL');
    assert.equal(failRes.ok, false);
    assert.ok(failRes.violations.some((v) => v.rule === 'PLATFORM_MUST_NOT_IMPORT_FEATURES'));
    assert.ok(failRes.violations.some((v) => v.rule === 'CROSS_FEATURE_INTERNAL_IMPORT'));
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});
