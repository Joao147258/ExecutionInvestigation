/**
 * @fileoverview Testes de segurança Linux, confinamento de caminhos, atomicidade e XDG.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { runStarterKitInit } from '../../scripts/starter-kit/init.mjs';
import { writeInvestigationReport } from '../../tools/investigation/index.mjs';
import {
  assertConfinedPath,
  resolveXdgDirs,
  validateSafeId,
  validateSafeSlug,
  writeFileAtomic,
} from '../../tools/platform/index.mjs';

test('writeFileAtomic writes atomically with durable option and cleans temporary files', () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'ie-sec-atomic-'));
  try {
    const target = path.join(base, 'sub dir', 'data.json');
    writeFileAtomic(target, '{"ok":true}\n', { mode: 0o600, dirMode: 0o700, durable: true });
    assert.equal(fs.readFileSync(target, 'utf8'), '{"ok":true}\n');
    const files = fs.readdirSync(path.dirname(target));
    assert.deepEqual(files, ['data.json']);
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('assertConfinedPath supports spaces/unicode and blocks traversal and symlink escapes', () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'ie-sec-confine-'));
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'ie-sec-outside-'));
  try {
    const root = path.join(base, 'espaço & ação');
    fs.mkdirSync(root, { recursive: true });
    const inside = assertConfinedPath(root, 'relatório/evidência.json');
    assert.ok(inside.startsWith(fs.realpathSync(root)));

    assert.throws(() => assertConfinedPath(root, '../escape.txt'), /PATH_TRAVERSAL_BLOCKED/);

    const sym = path.join(root, 'out-link');
    fs.symlinkSync(outside, sym);
    assert.throws(() => assertConfinedPath(root, 'out-link/secret.txt'), /SYMLINK_ESCAPE_BLOCKED/);
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
    fs.rmSync(outside, { recursive: true, force: true });
  }
});

test('validateSafeSlug, validateSafeId, writeInvestigationReport and rollback block traversal', () => {
  assert.equal(validateSafeSlug('../../etc/passwd', 'general'), 'general');
  assert.equal(validateSafeSlug('..', 'general'), 'general');
  assert.throws(() => validateSafeId('../evil'), /INVALID_IDENTIFIER/);
  assert.throws(() => validateSafeId('a/b'), /INVALID_IDENTIFIER/);

  const outBase = fs.mkdtempSync(path.join(os.tmpdir(), 'ie-sec-rep-'));
  try {
    const rep = writeInvestigationReport({
      evidence: { collectedAt: '2026-12-20T00:00:00Z', workspace: { path: '/tmp/x', git: {} }, doctor: {}, machine: {} },
      outputDir: outBase,
      topic: '..',
    });
    assert.ok(rep.outputDir.startsWith(fs.realpathSync(outBase)));

    const rbFail = runStarterKitInit({ target: outBase, mode: 'rollback', backupDir: outBase, rollbackId: '../evil' });
    assert.equal(rbFail.ok, false);
    assert.ok(rbFail.errors.some((e) => e.startsWith('INVALID_IDENTIFIER:')));
  } finally {
    fs.rmSync(outBase, { recursive: true, force: true });
  }
});

test('resolveXdgDirs respects XDG_* environment variables and falls back to homeDir', () => {
  const res = resolveXdgDirs(
    { XDG_CONFIG_HOME: '/tmp/xdg-cfg', XDG_STATE_HOME: '/tmp/xdg-state' },
    '/tmp/fake-home',
  );
  assert.equal(res.configHome, '/tmp/xdg-cfg');
  assert.equal(res.stateHome, '/tmp/xdg-state');
  assert.equal(res.dataHome, path.join('/tmp/fake-home', '.local', 'share'));
});
