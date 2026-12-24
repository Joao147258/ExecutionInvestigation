/**
 * @fileoverview Testes do validador de skills (`SKL-001`..`SKL-014`) e do validador de harness (`QG-HARN`).
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { validateHarnessGovernance, validateSkills } from '../../tools/validation/index.mjs';

test('validateSkills and validateHarnessGovernance pass on ExecutionInvestigation repository', () => {
  const skillsRes = validateSkills({ target: process.cwd() });
  assert.equal(skillsRes.ok, true, `Skill errors: ${JSON.stringify(skillsRes.errors)}`);
  assert.ok(skillsRes.coverage.totalSkills >= 10);
  assert.equal(skillsRes.behavioralEvaluation.status, 'NOT_RUN');

  const harnRes = validateHarnessGovernance({ target: process.cwd() });
  assert.equal(harnRes.ok, true, `Harness errors: ${JSON.stringify(harnRes.errors)}`);
});

test('validateSkills detects SKL-001, SKL-003, SKL-004, SKL-005, SKL-006, SKL-008, SKL-009', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ie-skill-val-'));
  try {
    const skRoot = path.join(tmp, 'templates', 'starter-kit', 'skills');
    fs.mkdirSync(path.join(skRoot, 'empty-skill'), { recursive: true });

    const brokenDir = path.join(skRoot, 'broken-skill');
    fs.mkdirSync(brokenDir, { recursive: true });
    fs.writeFileSync(
      path.join(brokenDir, 'SKILL.md'),
      `---\nname: wrong-name\ndescription: curta\n---\nVeja [link](missing.md), execute \`scripts/nope.mjs\`, caminho /home/alice/x e TODO.\n`,
    );

    const res = validateSkills({ target: tmp, skillRoots: ['templates/starter-kit/skills'] });
    assert.equal(res.ok, false);
    const rules = new Set(res.errors.map((e) => e.rule));
    for (const expected of ['SKL-001', 'SKL-003', 'SKL-004', 'SKL-005', 'SKL-006', 'SKL-008', 'SKL-009']) {
      assert.ok(rules.has(expected), `Expected ${expected} in ${JSON.stringify([...rules])}`);
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('validateHarnessGovernance detects broken links inside AGENTS.md', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ie-harn-val-'));
  try {
    fs.writeFileSync(path.join(tmp, 'AGENTS.md'), '# Agents\nConsulte [missing](docs/nope.md).\n');
    const res = validateHarnessGovernance({ target: tmp });
    assert.equal(res.ok, false);
    assert.ok(res.errors.some((e) => e.rule === 'HARN-BROKEN-LINK'));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
