/**
 * @fileoverview Testes da política de versionamento, .gitignore, .git/info/exclude e privacidade.
 */

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { runStarterKitInit } from '../../scripts/starter-kit/init.mjs';
import { verifyPublication } from '../../scripts/verify-publication.mjs';
import { verifySecurity } from '../../scripts/verify-security.mjs';
import { verifyVersioning } from '../../scripts/verify-versioning.mjs';
import {
  applyLocalExclude,
  planLocalExclude,
  resolveGitExcludePath,
} from '../../tools/platform/index.mjs';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const DIST_ROOT = path.join(REPO_ROOT, 'dist', 'starter-kit');

function git(cwd, args) {
  return spawnSync('git', args, { cwd, encoding: 'utf8' });
}

function initGitRepo(dir) {
  assert.equal(git(dir, ['init', '-q']).status, 0);
  assert.equal(git(dir, ['config', 'user.email', 'test@example.com']).status, 0);
  assert.equal(git(dir, ['config', 'user.name', 'Test User']).status, 0);
}

test('categorized .gitignore protects .local/* automatically without editing .gitignore and preserves .env.example', () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'ie-ver-repo-'));
  try {
    initGitRepo(base);
    fs.copyFileSync(path.join(REPO_ROOT, '.gitignore'), path.join(base, '.gitignore'));
    fs.writeFileSync(path.join(base, 'README.md'), '# Repo\n');
    fs.writeFileSync(path.join(base, 'AGENTS.md'), '# Agents\n');
    fs.writeFileSync(path.join(base, '.env.example'), 'PORT=3000\n');
    fs.writeFileSync(path.join(base, '.env'), 'API_KEY=local-only\n');

    fs.mkdirSync(path.join(base, '.local', 'planning'), { recursive: true });
    fs.mkdirSync(path.join(base, '.local', 'investigations'), { recursive: true });
    fs.writeFileSync(path.join(base, '.local', 'planning', 'plan-1.md'), 'private plan\n');
    fs.writeFileSync(path.join(base, '.local', 'investigations', 'case-a.md'), 'private notes\n');

    assert.equal(git(base, ['add', '.gitignore', 'README.md', 'AGENTS.md', '.env.example']).status, 0);
    assert.equal(git(base, ['commit', '-q', '-m', 'init']).status, 0);

    // Public files remain tracked/versionable; .local/* and .env are ignored automatically
    const statusRes = git(base, ['status', '--ignored', '--short']);
    assert.match(statusRes.stdout, /!!\s+\.local\//);
    assert.match(statusRes.stdout, /!!\s+\.env/);

    const ver = verifyVersioning({ target: base });
    assert.equal(ver.status, 'PASS', JSON.stringify(ver));

    // Legitimate local untracked & ignored .env must NOT fail checkSecurity
    const sec = verifySecurity({ target: base });
    assert.equal(sec.status, 'PASS', JSON.stringify(sec));
    assert.equal(sec.localIgnoredEnvFiles, 1);

    // Force-adding .local file must be caught immediately by QG-VER
    assert.equal(git(base, ['add', '-f', '.local/planning/plan-1.md']).status, 0);
    const forcedVer = verifyVersioning({ target: base });
    assert.equal(forcedVer.status, 'FAIL');
    assert.ok(forcedVer.errors.some((e) => e.rule === 'PRIVATE_FILE_STAGED' || e.rule === 'IGNORED_FILE_TRACKED'));
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('verifyVersioning catches previously tracked files, broad .gitignore rules, external symlinks, and history leaks', () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'ie-ver-neg-'));
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'ie-ver-out-'));
  try {
    initGitRepo(base);
    fs.writeFileSync(path.join(base, 'README.md'), '# Repo\n');
    fs.writeFileSync(path.join(base, 'AGENTS.md'), '# Agents\n');
    fs.writeFileSync(path.join(base, '.env.example'), 'PORT=3000\n');
    fs.writeFileSync(path.join(base, '.env'), 'SECRET=123\n');
    // Commit .env BEFORE adding .gitignore
    assert.equal(git(base, ['add', '.']).status, 0);
    assert.equal(git(base, ['commit', '-q', '-m', 'accidental env']).status, 0);

    // Now add .gitignore with an overly broad rule (*.md)
    fs.writeFileSync(path.join(base, '.gitignore'), '.local/\nrecords/execution-history/\n.env\n*.md\n');
    fs.symlinkSync(path.join(outside, 'secret.txt'), path.join(base, 'ext-link'));
    assert.equal(git(base, ['add', '-f', '.gitignore', 'ext-link']).status, 0);

    const ver = verifyVersioning({ target: base, checkHistory: true });
    assert.equal(ver.status, 'FAIL');
    const rules = new Set(ver.errors.map((e) => e.rule));
    assert.ok(rules.has('PRIVATE_FILE_TRACKED'), JSON.stringify(ver.errors));
    assert.ok(rules.has('IGNORED_FILE_TRACKED'), JSON.stringify(ver.errors));
    assert.ok(rules.has('OVERLY_BROAD_GITIGNORE_RULE'), JSON.stringify(ver.errors));
    assert.ok(rules.has('PUBLIC_FILE_IGNORED'), JSON.stringify(ver.errors));
    assert.ok(rules.has('SYMLINK_OUTSIDE_REPO'), JSON.stringify(ver.errors));
    assert.ok(rules.has('PRIVATE_FILE_IN_HISTORY'), JSON.stringify(ver.errors));

    // checkSecurity must fail when .env is tracked
    const sec = verifySecurity({ target: base });
    assert.equal(sec.status, 'FAIL');
    assert.ok(sec.findings.some((f) => f.rule === 'ENV_FILE_EXPOSED'));
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
    fs.rmSync(outside, { recursive: true, force: true });
  }
});

test('.git/info/exclude setup preserves existing rules, is idempotent, supports Git worktrees, and blocks non-git repos', () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'ie-exclude-wt-'));
  try {
    const nonGit = path.join(base, 'plain-dir');
    fs.mkdirSync(nonGit, { recursive: true });
    const blocked = planLocalExclude({ target: nonGit });
    assert.equal(blocked.ok, false);
    assert.equal(blocked.status, 'BLOCKED');

    const repo = path.join(base, 'main-repo');
    fs.mkdirSync(repo, { recursive: true });
    initGitRepo(repo);
    fs.writeFileSync(path.join(repo, 'README.md'), '# Main\n');
    assert.equal(git(repo, ['add', 'README.md']).status, 0);
    assert.equal(git(repo, ['commit', '-q', '-m', 'init']).status, 0);

    const loc = resolveGitExcludePath(repo);
    assert.equal(loc.ok, true);
    fs.writeFileSync(loc.excludePath, '# user custom comment\n*.custom-keep\n', 'utf8');

    const first = applyLocalExclude({ target: repo });
    assert.equal(first.ok, true);
    assert.equal(first.changed, true);

    const second = applyLocalExclude({ target: repo });
    assert.equal(second.ok, true);
    assert.equal(second.changed, false);

    const content = fs.readFileSync(loc.excludePath, 'utf8');
    assert.ok(content.includes('*.custom-keep'));
    assert.equal(content.match(/\.local\//g)?.length, 1);

    // Worktree shares info/exclude cleanly via git rev-parse --git-path info/exclude
    const wt = path.join(base, 'wt-feature');
    assert.equal(git(repo, ['worktree', 'add', '-q', '-b', 'feat-test', wt]).status, 0);
    const wtLoc = resolveGitExcludePath(wt);
    assert.equal(wtLoc.ok, true);
    assert.equal(wtLoc.isWorktree, true);
    assert.equal(fs.realpathSync(wtLoc.excludePath), fs.realpathSync(loc.excludePath));
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('Starter Kit consumer configures .git/info/exclude on --apply and passes verify-versioning', () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'ie-sk-ver-'));
  try {
    const projectDir = path.join(base, 'consumer-ver');
    const backupDir = path.join(base, 'backups');
    fs.mkdirSync(projectDir, { recursive: true });

    const applyRes = runStarterKitInit({
      target: projectDir,
      mode: 'apply',
      modules: 'base,validation',
      gitInit: true,
      sourceRoot: DIST_ROOT,
      backupDir,
    });
    assert.equal(applyRes.ok, true, JSON.stringify(applyRes));
    assert.equal(applyRes.localExclude?.ok, true);

    const ver = verifyVersioning({ target: projectDir });
    assert.equal(ver.status, 'PASS', JSON.stringify(ver));
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('checkPublication and checkVersioningPolicy return BLOCKED on corrupt .git instead of false PASS', () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'ie-corrupt-git-'));
  try {
    fs.writeFileSync(path.join(base, 'README.md'), '# R\n');
    fs.writeFileSync(path.join(base, 'CONTRIBUTING.md'), '# C\n');
    fs.writeFileSync(path.join(base, 'SECURITY.md'), '# S\n');
    fs.writeFileSync(path.join(base, 'CHANGELOG.md'), '# L\n');
    fs.writeFileSync(path.join(base, '.gitignore'), '.local/\nrecords/execution-history/\n.env\n');
    // Corrupt .git file pointing nowhere
    fs.writeFileSync(path.join(base, '.git'), 'gitdir: /nonexistent/path/nowhere\n');

    const pub = verifyPublication({ target: base });
    assert.equal(pub.status, 'BLOCKED');
    assert.equal(pub.ok, false);

    const ver = verifyVersioning({ target: base });
    assert.equal(ver.status, 'BLOCKED');
    assert.equal(ver.ok, false);
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});
