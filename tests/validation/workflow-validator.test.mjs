/**
 * @fileoverview Testes do validador de workflows do GitHub Actions (`QG-CI` / `CI-001`..`CI-007`).
 */

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { validateWorkflows } from '../../tools/validation/index.mjs';

const REPO_ROOT = path.resolve(import.meta.dirname, '..', '..');

function withTempWorkflow(yamlContent, fn) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ie-ci-test-'));
  try {
    if (yamlContent !== null) {
      const wfDir = path.join(tmp, '.github', 'workflows');
      fs.mkdirSync(wfDir, { recursive: true });
      fs.writeFileSync(path.join(wfDir, 'ci.yml'), yamlContent);
    }
    return fn(tmp);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

test('validateWorkflows aprova .github/workflows/ci.yml do repositório ExecutionInvestigation', () => {
  const res = validateWorkflows({ target: REPO_ROOT });
  assert.equal(res.ok, true);
  assert.equal(res.status, 'PASS');
  assert.equal(res.gateId, 'QG-CI');
  assert.ok(res.coverage.checkedWorkflows >= 1);
  assert.equal(res.errors.length, 0);
});

test('validateWorkflows retorna NOT_APPLICABLE quando .github/workflows/ não existe', () => {
  withTempWorkflow(null, (tmp) => {
    const res = validateWorkflows({ target: tmp });
    assert.equal(res.ok, true);
    assert.equal(res.status, 'NOT_APPLICABLE');
  });
});

test('CI-001 bloqueia caminhos pessoais e permite /home/runner oficial', () => {
  const syntheticUserPath = ['/', 'home', '/', 'alice', '/repo'].join('');
  const syntheticRunnerPath = ['/', 'home', '/', 'runner', '/work/repo'].join('');

  withTempWorkflow(
    [
      'name: CI',
      'on: [push]',
      'permissions:',
      '  contents: read',
      'jobs:',
      '  test:',
      '    runs-on: ubuntu-latest',
      '    timeout-minutes: 10',
      '    steps:',
      '      - uses: actions/checkout@11bd71901bbe5b1630ceea73d27597364c9af683',
      `      - run: echo ${syntheticRunnerPath}`,
    ].join('\n'),
    (tmp) => {
      const okRes = validateWorkflows({ target: tmp });
      assert.equal(okRes.ok, true, JSON.stringify(okRes.errors));
    },
  );

  withTempWorkflow(
    [
      'name: CI',
      'on: [push]',
      'permissions:',
      '  contents: read',
      'jobs:',
      '  test:',
      '    runs-on: ubuntu-latest',
      '    timeout-minutes: 10',
      '    steps:',
      '      - uses: actions/checkout@11bd71901bbe5b1630ceea73d27597364c9af683',
      `      - run: ls ${syntheticUserPath}`,
    ].join('\n'),
    (tmp) => {
      const badRes = validateWorkflows({ target: tmp });
      assert.equal(badRes.ok, false);
      assert.ok(badRes.errors.some((e) => e.rule === 'CI-001'));
    },
  );
});

test('CI-002 bloqueia dependências de diretórios locais privados', () => {
  const privAmb = ['~', '/.ambiente/cfg'].join('');
  const privGem = ['$HOME', '/.gemini/state'].join('');
  const privDotLocal = ['.local', '/planning/x.md'].join('');

  withTempWorkflow(
    [
      'name: CI',
      'on: [push]',
      'permissions:',
      '  contents: read',
      'jobs:',
      '  test:',
      '    runs-on: ubuntu-latest',
      '    timeout-minutes: 10',
      '    steps:',
      '      - uses: actions/checkout@11bd71901bbe5b1630ceea73d27597364c9af683',
      `      - run: cat ${privAmb} ${privGem} ${privDotLocal}`,
    ].join('\n'),
    (tmp) => {
      const res = validateWorkflows({ target: tmp });
      assert.equal(res.ok, false);
      assert.ok(res.errors.some((e) => e.rule === 'CI-002'));
    },
  );
});

test('CI-003..CI-007 detectam action sem SHA, permissions ausente/write-all, interpolação em run:, self-hosted e sem timeout', () => {
  withTempWorkflow(
    [
      'name: Unsafe CI',
      'on: [issues]',
      'permissions: write-all',
      'jobs:',
      '  test:',
      '    runs-on: self-hosted',
      '    steps:',
      '      - uses: actions/checkout@v4',
      '      - run: echo "${{ github.event.issue.title }}"',
    ].join('\n'),
    (tmp) => {
      const res = validateWorkflows({ target: tmp });
      assert.equal(res.ok, false);
      const rules = new Set(res.errors.map((e) => e.rule));
      assert.ok(rules.has('CI-003'));
      assert.ok(rules.has('CI-004'));
      assert.ok(rules.has('CI-005'));
      assert.ok(rules.has('CI-006'));
      assert.ok(rules.has('CI-007'));
    },
  );
});

test('CLI scripts/verify-workflows.mjs executa com exit code 0 e retorna gateId QG-CI', () => {
  const cli = spawnSync(
    process.execPath,
    ['scripts/verify-workflows.mjs', '--target', REPO_ROOT],
    { cwd: REPO_ROOT, encoding: 'utf8' },
  );
  assert.equal(cli.status, 0, cli.stderr);
  const parsed = JSON.parse(cli.stdout);
  assert.equal(parsed.gateId, 'QG-CI');
  assert.equal(parsed.status, 'PASS');
  assert.equal(parsed.ok, true);
});
