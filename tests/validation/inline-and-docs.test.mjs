/**
 * @fileoverview Testes do validador de documentação inline (`DOC-001`..`DOC-010`),
 * consistência documental (`CONS-001`..`CONS-004`) e auto-conformidade de `tools/validation/`.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  validateDocumentationConsistency,
  validateInlineDocumentation,
} from '../../tools/validation/index.mjs';

test('tools/validation/ satisfies its own inline documentation rules in strict mode (0 violations)', () => {
  const res = validateInlineDocumentation({
    target: process.cwd(),
    strict: true,
    files: [
      'tools/validation/index.mjs',
      'tools/validation/contracts/policy.mjs',
      'tools/validation/documentation/inline-validator.mjs',
      'tools/validation/documentation/consistency-validator.mjs',
      'tools/validation/skills/skill-validator.mjs',
      'tools/validation/harness/harness-validator.mjs',
      'tools/validation/scripts/script-validator.mjs',
      'tools/validation/metaverification/meta-runner.mjs',
    ],
  });
  assert.equal(res.ok, true, `Self-conformance violations: ${JSON.stringify(res.errors)}`);
  assert.equal(res.coverage.coverageRatio, 1);
});

test('inline-validator detects DOC-001, DOC-002, DOC-003, DOC-004, DOC-005, DOC-007, DOC-008, DOC-009, DOC-010', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ie-doc-inline-'));
  try {
    fs.writeFileSync(
      path.join(tmp, 'bad.mjs'),
      `import fs from 'node:fs';
export function noHeaderOrDoc(a) { return a; }

/** */
export function emptyDoc() { return 1; }

/**
 * TODO: implementar.
 * @param {string} ghost Parâmetro inexistente.
 */
export function mismatchAndEffects(realArg) {
  fs.writeFileSync('x.txt', realArg);
  return realArg;
}

/**
 * Descrição repetida propositalmente.
 * @returns {number} Valor.
 */
export function dupOne() { return 1; }

/**
 * Descrição repetida propositalmente.
 * @returns {number} Valor.
 */
export function dupTwo() { return 2; }
`,
    );

    const res = validateInlineDocumentation({ target: tmp, strict: true, files: ['bad.mjs'] });
    assert.equal(res.ok, false);
    const rules = new Set(res.errors.map((e) => e.rule));
    for (const expected of ['DOC-001', 'DOC-002', 'DOC-003', 'DOC-004', 'DOC-005', 'DOC-007', 'DOC-008', 'DOC-009', 'DOC-010']) {
      assert.ok(rules.has(expected), `Expected rule ${expected} in ${JSON.stringify([...rules])}`);
    }
    assert.equal(res.semanticReviewRequired, true);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('consistency-validator passes on ExecutionInvestigation and detects missing module README (CONS-001)', () => {
  const realRes = validateDocumentationConsistency({ target: process.cwd() });
  assert.equal(realRes.ok, true, `Consistency errors: ${JSON.stringify(realRes.errors)}`);
  assert.equal(realRes.coverage.moduleCoverageRatio, 1);

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ie-doc-cons-'));
  try {
    fs.mkdirSync(path.join(tmp, 'tools', 'demo'), { recursive: true });
    fs.writeFileSync(
      path.join(tmp, 'fma.config.json'),
      JSON.stringify({ layers: { platform: [], features: [{ name: 'demo', root: 'tools/demo' }] } }),
    );
    const badRes = validateDocumentationConsistency({ target: tmp });
    assert.equal(badRes.ok, false);
    assert.ok(badRes.errors.some((e) => e.rule === 'CONS-001'));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
