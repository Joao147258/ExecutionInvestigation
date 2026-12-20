/**
 * @fileoverview Testes isolados de `tools/projects/` em `os.tmpdir()`.
 */

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { readProjectCatalog, saveProjectCatalog } from '../../tools/projects/catalog.mjs';
import { runProjectDoctor } from '../../tools/projects/doctor.mjs';
import { scanProjectRoots } from '../../tools/projects/scanner.mjs';

function snapshotTreeHashes(dir) {
  const map = {};
  for (const name of fs.readdirSync(dir).sort()) {
    if (name === '.git') continue;
    const full = path.join(dir, name);
    const st = fs.statSync(full);
    if (st.isDirectory()) {
      Object.assign(map, snapshotTreeHashes(full));
    } else if (st.isFile()) {
      map[full] = crypto.createHash('sha256').update(fs.readFileSync(full)).digest('hex');
    }
  }
  return map;
}

test('projects scan/catalog/doctor detect worktree, preserve paused status, and never mutate scanned targets', () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'eh-projects-'));
  try {
    const rootDir = path.join(base, 'workspace-root');
    const mainRepo = path.join(rootDir, 'main-app');
    const worktreeRepo = path.join(rootDir, 'wt-app');
    const pausedProj = path.join(rootDir, 'paused-proj');
    const catalogPath = path.join(base, 'config', 'projects.json');

    fs.mkdirSync(mainRepo, { recursive: true });
    fs.mkdirSync(pausedProj, { recursive: true });
    fs.writeFileSync(path.join(mainRepo, 'AGENTS.md'), '# Main\n');
    fs.writeFileSync(path.join(mainRepo, 'package.json'), '{"name":"main-app"}\n');

    spawnSync('git', ['init', '-q'], { cwd: mainRepo });
    spawnSync('git', ['config', 'user.email', 'test@example.com'], { cwd: mainRepo });
    spawnSync('git', ['config', 'user.name', 'Test'], { cwd: mainRepo });
    spawnSync('git', ['add', '.'], { cwd: mainRepo });
    spawnSync('git', ['commit', '-q', '-m', 'init'], { cwd: mainRepo });
    spawnSync('git', ['worktree', 'add', '-q', '-b', 'wt-branch', worktreeRepo], { cwd: mainRepo });

    const beforeMain = snapshotTreeHashes(mainRepo);
    const beforePaused = snapshotTreeHashes(pausedProj);

    const scanRes = scanProjectRoots([rootDir]);
    assert.equal(scanRes.projects.length, 3);
    const wt = scanRes.projects.find((p) => p.name === 'wt-app');
    assert.equal(wt.git.isGit, true);
    assert.equal(wt.git.isWorktree, true);

    // Salva catálogo e marca paused-proj como paused
    saveProjectCatalog(scanRes.projects, catalogPath);
    const cat = readProjectCatalog(catalogPath);
    const targetPaused = cat.projects.find((p) => p.name === 'paused-proj');
    targetPaused.status = 'paused';
    fs.writeFileSync(catalogPath, `${JSON.stringify(cat, null, 2)}\n`);

    // Re-scan deve preservar status: 'paused'
    const scan2 = scanProjectRoots([rootDir]);
    saveProjectCatalog(scan2.projects, catalogPath);
    const cat2 = readProjectCatalog(catalogPath);
    assert.equal(cat2.projects.find((p) => p.name === 'paused-proj').status, 'paused');

    // Doctor em projeto paused pula checagens sem falhar
    const docPaused = runProjectDoctor({ target: pausedProj, catalogPath });
    assert.equal(docPaused.ok, true);
    assert.ok(docPaused.warnings.includes('PROJECT_PAUSED'));

    // Doctor em mainRepo passa
    const docMain = runProjectDoctor({ target: mainRepo, catalogPath });
    assert.equal(docMain.ok, true);

    assert.deepEqual(snapshotTreeHashes(mainRepo), beforeMain);
    assert.deepEqual(snapshotTreeHashes(pausedProj), beforePaused);
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});
