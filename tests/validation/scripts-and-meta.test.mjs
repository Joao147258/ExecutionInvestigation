/**
 * @fileoverview Testes do validador de scripts (`SCR-001`..`SCR-010`) e metaverificação (`QG-META`).
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { runMetaverification, validateScripts } from '../../tools/validation/index.mjs';

test('runMetaverification (QG-META) proves all controlled violations are detected', () => {
  const meta = runMetaverification();
  assert.equal(meta.status, 'PASS');
  assert.equal(meta.ok, true);
  assert.equal(meta.coverage.failedMutations, 0);
  assert.ok(meta.coverage.totalMutations >= 9);
});

test('validateScripts passes on ExecutionInvestigation and catches SCR-001, SCR-002, SCR-005, SCR-008', () => {
  const repoScripts = validateScripts({ target: process.cwd() });
  assert.equal(repoScripts.ok, true, `Script errors: ${JSON.stringify(repoScripts.errors)}`);
  assert.ok(repoScripts.coverage.totalScripts > 10);

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ie-scr-val-'));
  try {
    fs.mkdirSync(path.join(tmp, 'scripts'), { recursive: true });
    fs.writeFileSync(path.join(tmp, 'scripts', 'bad.js'), 'function x( { }\n');
    fs.writeFileSync(path.join(tmp, 'scripts', 'bad.sh'), '#!/bin/sh\necho "/home/bob/x"\n');

    const res = validateScripts({ target: tmp, strict: true, files: ['scripts/bad.js', 'scripts/bad.sh'] });
    assert.equal(res.ok, false);
    const rules = new Set([...res.errors, ...res.warnings].map((e) => e.rule));
    for (const expected of ['SCR-001', 'SCR-002', 'SCR-005', 'SCR-008']) {
      assert.ok(rules.has(expected), `Expected ${expected} in ${JSON.stringify([...rules])}`);
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
