/**
 * @fileoverview Testes abrangentes do verificador de fronteiras FMA (`verify-boundaries.mjs` / `fma-verifier.mjs`).
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { verifyBoundaries } from '../../scripts/verify-boundaries.mjs';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

test('ExecutionInvestigation validates itself with declarative FMA config and >0 files', () => {
  const res = verifyBoundaries({ target: REPO_ROOT });
  assert.equal(res.status, 'PASS', JSON.stringify(res));
  assert.equal(res.configMode, 'declarative');
  assert.ok(res.checkedFiles >= 50, `Expected >=50 checkedFiles, got ${res.checkedFiles}`);
  assert.equal(res.violations.length, 0);
});

test('verifyBoundaries passes on valid FMA structure and catches platform/cross-feature/nested-index/cycle/reexport violations', () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'eh-fma-test-'));
  try {
    const src = path.join(base, 'apps', 'api', 'src');
    fs.mkdirSync(path.join(src, 'app'), { recursive: true });
    fs.mkdirSync(path.join(src, 'platform'), { recursive: true });
    fs.mkdirSync(path.join(src, 'features', 'users'), { recursive: true });
    fs.mkdirSync(path.join(src, 'features', 'orders', 'sub'), { recursive: true });

    fs.writeFileSync(path.join(src, 'platform', 'logger.mjs'), 'export const log = () => {};\n');
    fs.writeFileSync(path.join(src, 'features', 'orders', 'internal.mjs'), 'import { log } from "../../platform/logger.mjs";\nexport const secretOrder = 1;\nexport { log };\n');
    fs.writeFileSync(path.join(src, 'features', 'orders', 'sub', 'index.mjs'), 'export const nested = 2;\n');
    fs.writeFileSync(path.join(src, 'features', 'orders', 'index.mjs'), 'export { secretOrder } from "./internal.mjs";\n');
    fs.writeFileSync(
      path.join(src, 'features', 'users', 'index.mjs'),
      `// import { secretOrder } from '../orders/internal.mjs'; (comment must be ignored)
import { secretOrder } from '../orders/index.mjs';
import { log } from '../../platform/logger.mjs';
export { secretOrder, log };
`,
    );
    fs.writeFileSync(path.join(src, 'app', 'main.mjs'), 'import { secretOrder } from "../features/users/index.mjs";\nexport { secretOrder };\n');

    const okRes = verifyBoundaries({ target: base });
    assert.equal(okRes.status, 'PASS', JSON.stringify(okRes));
    assert.equal(okRes.checkedFiles, 6);

    // 1. platform -> features + nested sub/index.mjs + reexport bypass + cycle
    fs.writeFileSync(path.join(src, 'platform', 'logger.mjs'), 'import { secretOrder } from "../features/orders/index.mjs";\nexport const log = () => secretOrder;\n');
    fs.writeFileSync(path.join(src, 'features', 'users', 'bad-nested.mjs'), 'import { nested } from "../orders/sub/index.mjs";\nexport { nested };\n');
    fs.writeFileSync(path.join(src, 'features', 'users', 'bad-reexport.mjs'), 'export { secretOrder } from "../orders/internal.mjs";\n');
    fs.writeFileSync(path.join(src, 'features', 'orders', 'cycle.mjs'), 'import { secretOrder } from "../users/index.mjs";\nexport { secretOrder };\n');

    const failRes = verifyBoundaries({ target: base });
    assert.equal(failRes.status, 'FAIL');
    const rules = new Set(failRes.violations.map((v) => v.rule));
    assert.ok(rules.has('FMA_PLATFORM_TO_FEATURE'), JSON.stringify(failRes.violations));
    assert.ok(rules.has('FMA_CROSS_FEATURE_INTERNAL'), JSON.stringify(failRes.violations));
    assert.ok(rules.has('FMA_REEXPORT_BYPASS'), JSON.stringify(failRes.violations));
    assert.ok(rules.has('FMA_DEPENDENCY_CYCLE'), JSON.stringify(failRes.violations));
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('verifyBoundaries blocks features->app, platform->app, and app->feature(internal) by default', () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'ei-fma-rules-'));
  try {
    const src = path.join(base, 'apps', 'web', 'src');
    fs.mkdirSync(path.join(src, 'app'), { recursive: true });
    fs.mkdirSync(path.join(src, 'platform'), { recursive: true });
    fs.mkdirSync(path.join(src, 'features', 'auth'), { recursive: true });

    fs.writeFileSync(path.join(src, 'app', 'bootstrap.mjs'), 'import { x } from "../features/auth/internal.mjs";\nexport const b = x;\n');
    fs.writeFileSync(path.join(src, 'platform', 'util.mjs'), 'import { b } from "../app/bootstrap.mjs";\nexport const u = b;\n');
    fs.writeFileSync(path.join(src, 'features', 'auth', 'index.mjs'), 'export { x } from "./internal.mjs";\n');
    fs.writeFileSync(path.join(src, 'features', 'auth', 'internal.mjs'), 'import { b } from "../../app/bootstrap.mjs";\nexport const x = b || 1;\n');

    const res = verifyBoundaries({ target: base });
    assert.equal(res.status, 'FAIL');
    const rules = new Set(res.violations.map((v) => v.rule));
    assert.ok(rules.has('FMA_FEATURE_TO_APP'), JSON.stringify(res.violations));
    assert.ok(rules.has('FMA_PLATFORM_TO_APP'), JSON.stringify(res.violations));
    assert.ok(rules.has('FMA_CROSS_FEATURE_INTERNAL'), JSON.stringify(res.violations));
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('verifyBoundaries handles declarative fma.config.json, aliases, dynamic imports, CJS, type-only, 0-files, and exceptions', () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'eh-fma-decl-'));
  try {
    // 0 files with fma.config.json must FAIL (never PASS)
    fs.mkdirSync(path.join(base, 'src', 'platform'), { recursive: true });
    fs.writeFileSync(
      path.join(base, 'fma.config.json'),
      JSON.stringify({
        schemaVersion: '1.0',
        roots: ['src'],
        layers: {
          platform: ['src/platform'],
          features: [{ name: 'a', root: 'src/features/a', entrypoints: ['index.ts'] }, { name: 'b', root: 'src/features/b', entrypoints: ['index.ts'] }],
        },
        dynamicImportPolicy: 'error',
        typeOnlyPolicy: 'allow-cross-feature-types',
      }),
    );
    fs.mkdirSync(path.join(base, 'src', 'features', 'a'), { recursive: true });
    fs.mkdirSync(path.join(base, 'src', 'features', 'b'), { recursive: true });
    const zeroRes = verifyBoundaries({ target: base });
    assert.equal(zeroRes.status, 'FAIL');
    assert.ok(zeroRes.violations.some((v) => v.rule === 'FMA_NO_FILES_ANALYZED'));

    // Add tsconfig paths, type-only import, dynamic import(expr), unresolved import, CJS require
    fs.writeFileSync(
      path.join(base, 'tsconfig.json'),
      JSON.stringify({ compilerOptions: { baseUrl: '.', paths: { '@feat/*': ['src/features/*'] } } }),
    );
    fs.writeFileSync(path.join(base, 'src', 'features', 'b', 'index.ts'), 'export const b = 1;\n');
    fs.writeFileSync(path.join(base, 'src', 'features', 'b', 'internal.ts'), 'export type BType = { id: string };\nexport const secret = 2;\n');
    fs.writeFileSync(
      path.join(base, 'src', 'features', 'a', 'index.ts'),
      `import type { BType } from '@feat/b/internal';
const x = require('../b/internal');
const dyn = import(someVar);
import { missing } from './does-not-exist';
export type { BType };
export { x, dyn, missing };
`,
    );

    const res = verifyBoundaries({ target: base });
    assert.equal(res.status, 'FAIL');
    const rules = res.violations.map((v) => v.rule);
    assert.ok(rules.includes('FMA_CROSS_FEATURE_INTERNAL'), 'Should catch CJS require into internal');
    assert.ok(rules.includes('FMA_DYNAMIC_IMPORT_UNANALYZABLE'), 'Should catch non-literal dynamic import');
    assert.ok(rules.includes('FMA_UNRESOLVED_IMPORT'), 'Should catch missing relative import');
    // import type to @feat/b/internal should NOT violate because typeOnlyPolicy is allow-cross-feature-types
    assert.equal(
      res.violations.filter((v) => v.line === 1 && v.rule === 'FMA_CROSS_FEATURE_INTERNAL').length,
      0,
    );

    // Expired exception check
    const cfgWithExpired = JSON.parse(fs.readFileSync(path.join(base, 'fma.config.json'), 'utf8'));
    cfgWithExpired.exceptions = [
      { id: 'EX-1', rule: 'FMA_CROSS_FEATURE_INTERNAL', from: 'src/features/a', justification: 'legacy', owner: 'arch', reviewDate: '2020-01-01' },
    ];
    fs.writeFileSync(path.join(base, 'fma.config.json'), JSON.stringify(cfgWithExpired));
    const expRes = verifyBoundaries({ target: base, today: '2026-12-20' });
    assert.ok(expRes.violations.some((v) => v.rule === 'FMA_EXPIRED_EXCEPTION'));
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('verifyBoundaries blocks features->app, platform->app, and app->feature(internal) by default', () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'ei-fma-rules-'));
  try {
    const src = path.join(base, 'apps', 'web', 'src');
    fs.mkdirSync(path.join(src, 'app'), { recursive: true });
    fs.mkdirSync(path.join(src, 'platform'), { recursive: true });
    fs.mkdirSync(path.join(src, 'features', 'auth'), { recursive: true });

    fs.writeFileSync(path.join(src, 'app', 'bootstrap.mjs'), 'import { x } from "../features/auth/internal.mjs";\nexport const b = x;\n');
    fs.writeFileSync(path.join(src, 'platform', 'util.mjs'), 'import { b } from "../app/bootstrap.mjs";\nexport const u = b;\n');
    fs.writeFileSync(path.join(src, 'features', 'auth', 'index.mjs'), 'export { x } from "./internal.mjs";\n');
    fs.writeFileSync(path.join(src, 'features', 'auth', 'internal.mjs'), 'import { b } from "../../app/bootstrap.mjs";\nexport const x = b || 1;\n');

    const res = verifyBoundaries({ target: base });
    assert.equal(res.status, 'FAIL');
    const rules = new Set(res.violations.map((v) => v.rule));
    assert.ok(rules.has('FMA_FEATURE_TO_APP'), JSON.stringify(res.violations));
    assert.ok(rules.has('FMA_PLATFORM_TO_APP'), JSON.stringify(res.violations));
    assert.ok(rules.has('FMA_CROSS_FEATURE_INTERNAL'), JSON.stringify(res.violations));
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});
