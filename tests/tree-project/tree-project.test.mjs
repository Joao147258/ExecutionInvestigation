/**
 * @fileoverview Testes unitários e CLI do TreeProject MVP (`TP-00`..`TP-03`).
 */

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  classifyResource,
  formatTreeJson,
  formatTreeMarkdown,
  formatTreeText,
  scanProjectTree,
} from '../../tools/tree-project/index.mjs';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

function makeFixtureRepo() {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'tree-proj-'));
  const outside = path.join(base, 'outside-secret');
  const repo = path.join(base, 'sample-repo');
  fs.mkdirSync(outside, { recursive: true });
  fs.writeFileSync(path.join(outside, 'secret.txt'), 'TOP_SECRET');

  fs.mkdirSync(path.join(repo, 'src'), { recursive: true });
  fs.mkdirSync(path.join(repo, 'tests'), { recursive: true });
  fs.mkdirSync(path.join(repo, 'docs', 'contracts'), { recursive: true });
  fs.mkdirSync(path.join(repo, '.local', 'notes'), { recursive: true });
  fs.mkdirSync(path.join(repo, 'node_modules', 'pkg'), { recursive: true });

  fs.writeFileSync(path.join(repo, 'package.json'), '{"name":"sample"}\n');
  fs.writeFileSync(path.join(repo, 'README.md'), '# Sample\n');
  fs.writeFileSync(path.join(repo, 'src', 'app.mjs'), 'export const x = 1;\n');
  fs.writeFileSync(path.join(repo, 'tests', 'app.test.mjs'), 'import assert from "node:assert";\n');
  fs.writeFileSync(path.join(repo, 'docs', 'contracts', 'api.contract.json'), '{}\n');
  fs.writeFileSync(path.join(repo, '.env'), 'TOKEN=secret\n');
  fs.writeFileSync(path.join(repo, '.local', 'notes', 'private.md'), 'private\n');
  fs.writeFileSync(path.join(repo, 'node_modules', 'pkg', 'index.js'), 'module.exports = {};\n');

  // Symlink externo que deve ser ignorado com aviso
  fs.symlinkSync(outside, path.join(repo, 'ext-link'));

  spawnSync('git', ['init', '-q'], { cwd: repo });
  spawnSync('git', ['config', 'user.email', 'test@example.invalid'], { cwd: repo });
  spawnSync('git', ['config', 'user.name', 'Tester'], { cwd: repo });
  spawnSync('git', ['add', 'package.json', 'README.md', 'src/app.mjs', 'tests/app.test.mjs', 'docs/contracts/api.contract.json'], { cwd: repo });
  spawnSync('git', ['commit', '-q', '-m', 'init'], { cwd: repo });

  return { base, repo };
}

test('scanProjectTree is deterministic, excludes private/dependencies, and blocks external symlinks', () => {
  const { base, repo } = makeFixtureRepo();
  try {
    const res1 = scanProjectTree({ target: repo, mode: 'working-tree', includeHashes: true });
    const res2 = scanProjectTree({ target: repo, mode: 'working-tree', includeHashes: true });
    assert.equal(res1.ok, true);
    assert.equal(res1.structuralHash, res2.structuralHash);

    const paths = new Set(res1.nodes.map((n) => n.path));
    assert.ok(paths.has('src/app.mjs'));
    assert.ok(paths.has('tests/app.test.mjs'));
    assert.ok(paths.has('docs/contracts/api.contract.json'));
    assert.equal(paths.has('.env'), false);
    assert.equal(paths.has('.local/notes/private.md'), false);
    assert.equal(paths.has('node_modules/pkg/index.js'), false);
    assert.equal(paths.has('ext-link'), false);
    assert.ok(res1.warnings.includes('EXTERNAL_SYMLINK_SKIPPED:ext-link'));

    // Modo includePrivate inclui .local e .env
    const priv = scanProjectTree({ target: repo, mode: 'working-tree', includePrivate: true });
    const privPaths = new Set(priv.nodes.map((n) => n.path));
    assert.ok(privPaths.has('.env'));
    assert.ok(privPaths.has('.local/notes/private.md'));
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('scanProjectTree supports versioned, scoped, summary modes and rejects path traversal', () => {
  const { base, repo } = makeFixtureRepo();
  try {
    const ver = scanProjectTree({ target: repo, mode: 'versioned' });
    assert.equal(ver.ok, true);
    assert.ok(ver.nodes.some((n) => n.path === 'src/app.mjs'));

    const scoped = scanProjectTree({ target: repo, mode: 'scoped', subpath: 'src' });
    assert.equal(scoped.ok, true);
    assert.ok(scoped.nodes.some((n) => n.path === 'src/app.mjs'));
    assert.equal(scoped.nodes.some((n) => n.path === 'tests/app.test.mjs'), false);

    const summary = scanProjectTree({ target: repo, mode: 'summary' });
    assert.equal(summary.ok, true);
    assert.equal(summary.scope.maxDepth, 2);

    const traversal = scanProjectTree({ target: repo, mode: 'scoped', subpath: '../../etc' });
    assert.equal(traversal.ok, false);
    assert.equal(traversal.status, 'BLOCKED');

    const nonGit = scanProjectTree({ target: base, mode: 'versioned' });
    assert.equal(nonGit.ok, false);
    assert.equal(nonGit.status, 'BLOCKED');
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('classifyResource and formatters produce expected classifications and outputs', () => {
  assert.equal(classifyResource({ relPath: 'src/index.mjs', name: 'index.mjs', type: 'file' }).classification, 'source');
  assert.equal(classifyResource({ relPath: 'tests/a.test.mjs', name: 'a.test.mjs', type: 'file' }).classification, 'test');
  assert.equal(classifyResource({ relPath: 'docs/contracts/x.contract.json', name: 'x.contract.json', type: 'file' }).classification, 'contract');
  assert.equal(classifyResource({ relPath: '.local/x.md', name: 'x.md', type: 'file' }).classification, 'private');

  const res = scanProjectTree({ target: REPO_ROOT, mode: 'versioned', maxDepth: 2 });
  assert.equal(res.ok, true);
  assert.ok(JSON.parse(formatTreeJson(res)).structuralHash);
  assert.ok(formatTreeText(res).includes('# TreeProject'));
  assert.ok(formatTreeMarkdown(res).includes('## Distribuição por Classificação'));
});

test('dev-base tree scan, show, and export CLI execute cleanly', () => {
  const tmpOut = fs.mkdtempSync(path.join(os.tmpdir(), 'tree-cli-'));
  try {
    const outMd = path.join(tmpOut, 'tree.md');
    const scanCli = spawnSync(
      process.execPath,
      ['bin/dev-base.mjs', 'tree', 'scan', '--target', '.', '--mode', 'versioned', '--depth', '2'],
      { cwd: REPO_ROOT, encoding: 'utf8' },
    );
    assert.equal(scanCli.status, 0, scanCli.stderr);
    const parsed = JSON.parse(scanCli.stdout);
    assert.equal(parsed.ok, true);
    assert.equal(parsed.command, 'tree scan');

    const showCli = spawnSync(
      process.execPath,
      ['bin/dev-base.mjs', 'tree', 'show', '--target', '.', '--depth', '1'],
      { cwd: REPO_ROOT, encoding: 'utf8' },
    );
    assert.equal(showCli.status, 0, showCli.stderr);
    assert.ok(showCli.stdout.includes('# TreeProject'));

    const exportCli = spawnSync(
      process.execPath,
      ['bin/dev-base.mjs', 'tree', 'export', '--target', '.', '--format', 'markdown', '--depth', '2', '--output', outMd],
      { cwd: REPO_ROOT, encoding: 'utf8' },
    );
    assert.equal(exportCli.status, 0, exportCli.stderr);
    assert.ok(fs.existsSync(outMd));
    assert.ok(fs.readFileSync(outMd, 'utf8').includes('# Mapa Estrutural'));
  } finally {
    fs.rmSync(tmpOut, { recursive: true, force: true });
  }
});
