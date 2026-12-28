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
  createTreeSnapshot,
  diffTreeSnapshots,
  formatTreeDiffMarkdown,
  formatTreeDiffText,
  formatTreeJson,
  formatTreeMarkdown,
  formatTreeText,
  listTreeSnapshots,
  loadTreeSnapshot,
  projectPlannedTree,
  queryProjectTree,
  saveTreeSnapshot,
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

test('TP-04..TP-06: snapshot persistence, structural diff (add/remove/modify/move), query, and planned projection', () => {
  const { base, repo } = makeFixtureRepo();
  const storeDir = path.join(base, 'snap-store');
  try {
    const scan1 = scanProjectTree({ target: repo, mode: 'working-tree', includeHashes: true });
    const snap1 = createTreeSnapshot(scan1, { label: 'baseline' });
    assert.equal(snap1.ok, true);
    assert.ok(snap1.snapshotId.startsWith('snap:'));

    const saved1 = saveTreeSnapshot(snap1, { storeDir });
    assert.equal(saved1.ok, true);
    assert.ok(fs.existsSync(saved1.filePath));

    // Mutar repo: mover src/app.mjs -> src/core/app.mjs, modificar README.md, adicionar src/new.mjs
    fs.mkdirSync(path.join(repo, 'src', 'core'), { recursive: true });
    fs.renameSync(path.join(repo, 'src', 'app.mjs'), path.join(repo, 'src', 'core', 'app.mjs'));
    fs.writeFileSync(path.join(repo, 'README.md'), '# Sample Updated\nMore lines.\n');
    fs.writeFileSync(path.join(repo, 'src', 'new.mjs'), 'export const y = 2;\n');

    const scan2 = scanProjectTree({ target: repo, mode: 'working-tree', includeHashes: true });
    const snap2 = createTreeSnapshot(scan2, { label: 'after-refactor' });
    const saved2 = saveTreeSnapshot(snap2, { storeDir });
    assert.equal(saved2.ok, true);

    const listed = listTreeSnapshots({ storeDir });
    assert.equal(listed.ok, true);
    assert.equal(listed.snapshots.length, 2);

    const loaded1 = loadTreeSnapshot({ storeDir, snapshotIdOrPath: snap1.snapshotId });
    const loadedLatest = loadTreeSnapshot({ storeDir, snapshotIdOrPath: 'latest' });
    assert.equal(loaded1.ok, true);
    assert.equal(loadedLatest.ok, true);

    const diff = diffTreeSnapshots(loaded1, snap2);
    assert.equal(diff.ok, true);
    assert.equal(diff.identical, false);
    assert.ok(diff.added.some((a) => a.path === 'src/new.mjs'));
    assert.ok(diff.modified.some((m) => m.path === 'README.md'));
    assert.ok(diff.moved.some((mv) => mv.from === 'src/app.mjs' && mv.to === 'src/core/app.mjs' && mv.matchBasis === 'contentHash'));
    assert.ok(formatTreeDiffText(diff).includes('-> src/app.mjs => src/core/app.mjs'));
    assert.ok(formatTreeDiffMarkdown(diff).includes('## Movidos'));

    // TP-06: Query seletiva e projeção planejada
    const q = queryProjectTree(snap2, { classification: 'source', extension: '.mjs', pathPrefix: 'src' });
    assert.equal(q.ok, true);
    assert.ok(q.nodes.some((n) => n.path === 'src/core/app.mjs'));
    assert.ok(q.nodes.some((n) => n.path === 'src/new.mjs'));
    assert.equal(q.nodes.some((n) => n.path === 'README.md'), false);

    const planned = projectPlannedTree(snap2, {
      add: [{ path: 'src/planned.mjs' }],
      remove: ['src/new.mjs'],
    });
    assert.equal(planned.ok, true);
    assert.equal(planned.perspective, 'planned');
    assert.ok(planned.diffFromBase.added.some((a) => a.path === 'src/planned.mjs'));
    assert.ok(planned.diffFromBase.removed.some((r) => r.path === 'src/new.mjs'));

    // Cenários negativos e confinamento
    const badLoad = loadTreeSnapshot({ storeDir, snapshotIdOrPath: '../../etc/passwd' });
    assert.equal(badLoad.ok, false);
    assert.equal(badLoad.status, 'BLOCKED');

    const badDiff = diffTreeSnapshots({ ok: false }, snap2);
    assert.equal(badDiff.ok, false);
    assert.equal(badDiff.status, 'BLOCKED');
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('dev-base tree snapshot, snapshots, diff, and query CLI execute cleanly', () => {
  const { base, repo } = makeFixtureRepo();
  const storeDir = path.join(base, 'cli-store');
  try {
    const s1 = spawnSync(
      process.execPath,
      ['bin/dev-base.mjs', 'tree', 'snapshot', '--target', repo, '--store', storeDir, '--label', 's1', '--hashes'],
      { cwd: REPO_ROOT, encoding: 'utf8' },
    );
    assert.equal(s1.status, 0, s1.stderr);
    const p1 = JSON.parse(s1.stdout);
    assert.equal(p1.ok, true);

    fs.writeFileSync(path.join(repo, 'src', 'added-cli.mjs'), 'export const z = 3;\n');
    const s2 = spawnSync(
      process.execPath,
      ['bin/dev-base.mjs', 'tree', 'snapshot', '--target', repo, '--store', storeDir, '--label', 's2', '--hashes'],
      { cwd: REPO_ROOT, encoding: 'utf8' },
    );
    assert.equal(s2.status, 0, s2.stderr);
    const p2 = JSON.parse(s2.stdout);
    assert.equal(p2.ok, true);

    const listCli = spawnSync(
      process.execPath,
      ['bin/dev-base.mjs', 'tree', 'snapshots', '--store', storeDir],
      { cwd: REPO_ROOT, encoding: 'utf8' },
    );
    assert.equal(listCli.status, 0, listCli.stderr);
    assert.equal(JSON.parse(listCli.stdout).snapshots.length, 2);

    const diffCli = spawnSync(
      process.execPath,
      ['bin/dev-base.mjs', 'tree', 'diff', '--store', storeDir, '--base', p1.snapshotId, '--to', p2.snapshotId, '--format', 'text'],
      { cwd: REPO_ROOT, encoding: 'utf8' },
    );
    assert.equal(diffCli.status, 0, diffCli.stderr);
    assert.ok(diffCli.stdout.includes('+ src/added-cli.mjs'));

    const qCli = spawnSync(
      process.execPath,
      ['bin/dev-base.mjs', 'tree', 'query', '--store', storeDir, '--snapshot', p2.snapshotId, '--ext', '.mjs', '--prefix', 'src'],
      { cwd: REPO_ROOT, encoding: 'utf8' },
    );
    assert.equal(qCli.status, 0, qCli.stderr);
    const qParsed = JSON.parse(qCli.stdout);
    assert.equal(qParsed.ok, true);
    assert.ok(qParsed.nodes.some((n) => n.path === 'src/added-cli.mjs'));
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});
