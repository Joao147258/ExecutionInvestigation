/**
 * @fileoverview Testes da feature `tools/sandbox/` e integração SBX (`tests/sandbox/sandbox.test.mjs`).
 */

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  listSandboxProfiles,
  planSandbox,
  probeSandboxHost,
  verifySandboxConfigs,
} from '../../tools/sandbox/index.mjs';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

test('listSandboxProfiles and verifySandboxConfigs pass on ExecutionInvestigation', () => {
  const listRes = listSandboxProfiles({ target: REPO_ROOT });
  assert.equal(listRes.ok, true);
  assert.ok(listRes.baseManifest);
  const names = listRes.profiles.map((p) => p.name);
  assert.ok(names.includes('essential'));
  assert.ok(names.includes('full'));

  const verRes = verifySandboxConfigs({ target: REPO_ROOT });
  assert.equal(verRes.status, 'PASS', JSON.stringify(verRes));
  assert.ok(verRes.checkedFiles >= 4);
});

test('verifySandboxConfigs catches missing agent, writableEnvFiles: true, and sensitive mounts', () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'ie-sbx-neg-'));
  try {
    fs.mkdirSync(path.join(base, 'sandbox'), { recursive: true });
    fs.writeFileSync(
      path.join(base, 'sandbox', 'sbxenv.yaml'),
      'schemaVersion: "1"\nname: bad\nworkspace: $HOME\nsandboxOptions:\n  writableEnvFiles: true\n',
    );
    const res = verifySandboxConfigs({ target: base });
    assert.equal(res.status, 'FAIL');
    const rules = new Set(res.errors.map((e) => e.rule));
    assert.ok(rules.has('SBX_AGENT_REQUIRED'));
    assert.ok(rules.has('SBX_WRITABLE_ENV_FILES_FORBIDDEN'));
    assert.ok(rules.has('SBX_SENSITIVE_HOST_MOUNT_FORBIDDEN'));
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('probeSandboxHost and planSandbox return BLOCKED when sbx binary is missing', () => {
  const probe = probeSandboxHost({
    sbxBin: 'nonexistent-sbx-binary-xyz',
    probeCmd: (cmd) => (cmd === 'nonexistent-sbx-binary-xyz'
      ? { present: false, version: null, status: 'ENOENT' }
      : { present: true, version: '1.0', status: 'OK' }),
    checkKvm: () => ({ present: true, readable: true, writable: true }),
  });
  assert.equal(probe.status, 'BLOCKED');
  assert.equal(probe.readiness, 'MISSING_SBX');

  const planRes = planSandbox({
    target: REPO_ROOT,
    profile: 'essential',
    sbxBin: 'nonexistent-sbx-binary-xyz',
    probeCmd: () => ({ present: false, version: null, status: 'ENOENT' }),
    checkKvm: () => ({ present: true, readable: true, writable: true }),
  });
  assert.equal(planRes.status, 'BLOCKED');
  assert.equal(planRes.blockReason, 'SBX_CLI_NOT_INSTALLED');
});

test('probeSandboxHost blocks native win32 and instructs running inside WSL2', () => {
  const winProbe = probeSandboxHost({
    platform: 'win32',
    probeCmd: () => ({ present: true, version: '1.0', status: 'OK' }),
    checkKvm: () => ({ present: false, readable: false, writable: false }),
  });
  assert.equal(winProbe.ok, false);
  assert.equal(winProbe.status, 'BLOCKED');
  assert.equal(winProbe.readiness, 'WSL2_REQUIRED');
  assert.ok(winProbe.missing.includes('RUN_INSIDE_WSL2'));
  assert.match(winProbe.recommendation, /WSL2/);
});

test('dev-base.mjs sandbox verify and shellcheck on sandbox/scripts/*.sh pass', () => {
  const cliRes = spawnSync(
    process.execPath,
    ['bin/dev-base.mjs', 'sandbox', 'verify', '--target', REPO_ROOT, '--json'],
    { cwd: REPO_ROOT, encoding: 'utf8' },
  );
  assert.equal(cliRes.status, 0, cliRes.stdout + cliRes.stderr);
  const parsed = JSON.parse(cliRes.stdout);
  assert.equal(parsed.status, 'PASS');

  const shRes = spawnSync('shellcheck', [
    path.join(REPO_ROOT, 'sandbox/scripts/sbx-bootstrap.sh'),
    path.join(REPO_ROOT, 'sandbox/scripts/provision-essential.sh'),
    path.join(REPO_ROOT, 'sandbox/scripts/provision-full.sh'),
  ], { encoding: 'utf8' });
  assert.equal(shRes.status, 0, shRes.stdout + shRes.stderr);
});
