/**
 * @fileoverview Simulação de clone limpo sem estado local do mantenedor.
 */

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

test('clean clone simulation builds Starter Kit and passes fast quality gates independently of local state', () => {
  const cloneDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ie-clean-clone-'));
  try {
    const ls = spawnSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], { cwd: REPO_ROOT, encoding: 'utf8' });
    assert.equal(ls.status, 0);
    const tracked = ls.stdout.split(/\r?\n/).filter(Boolean);
    for (const rel of tracked) {
      const src = path.join(REPO_ROOT, rel);
      const dst = path.join(cloneDir, rel);
      if (!fs.existsSync(src)) continue;
      fs.mkdirSync(path.dirname(dst), { recursive: true });
      fs.copyFileSync(src, dst);
    }

    const buildRes = spawnSync(process.execPath, ['scripts/build-starter-kit.mjs'], { cwd: cloneDir, encoding: 'utf8' });
    assert.equal(buildRes.status, 0, buildRes.stderr);

    const fastRes = spawnSync(
      process.execPath,
      ['scripts/verify-all.mjs', '--target', cloneDir, '--profile', 'fast'],
      { cwd: cloneDir, encoding: 'utf8' },
    );
    assert.equal(fastRes.status, 0, fastRes.stdout + fastRes.stderr);
    const report = JSON.parse(fastRes.stdout);
    assert.equal(report.status, 'PASS');
  } finally {
    fs.rmSync(cloneDir, { recursive: true, force: true });
  }
});
