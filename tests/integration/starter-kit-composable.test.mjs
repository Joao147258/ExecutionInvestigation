/**
 * @fileoverview Testes do Starter Kit composável (`scripts/starter-kit/init.mjs`).
 */

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { runStarterKitInit } from '../../scripts/starter-kit/init.mjs';
import { verifyConfig } from '../../scripts/verify-config.mjs';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const DIST_ROOT = path.join(REPO_ROOT, 'dist', 'starter-kit');

test('starter-kit init --plan writes nothing; --apply installs modules; --update blocks local modifications; --rollback & --remove work', () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'eh-sk-comp-'));
  try {
    const projectDir = path.join(base, 'my-new-tool');
    const backupDir = path.join(base, 'backups');
    fs.mkdirSync(projectDir, { recursive: true });

    // 1. --plan não escreve nada
    const planRes = runStarterKitInit({
      target: projectDir,
      mode: 'plan',
      modules: 'base,fma,containers,sandbox,validation',
      sourceRoot: DIST_ROOT,
      backupDir,
    });
    assert.equal(planRes.ok, true);
    assert.equal(fs.readdirSync(projectDir).length, 0);

    // 2. --apply com --git-init instala módulos sem execution-history
    const applyRes = runStarterKitInit({
      target: projectDir,
      mode: 'apply',
      modules: 'base,fma,containers,sandbox,validation',
      gitInit: true,
      sourceRoot: DIST_ROOT,
      backupDir,
    });
    assert.equal(applyRes.ok, true);
    assert.ok(fs.existsSync(path.join(projectDir, '.git')));
    assert.ok(fs.existsSync(path.join(projectDir, 'AGENTS.md')));
    assert.ok(fs.existsSync(path.join(projectDir, 'compose.yaml')));
    assert.ok(fs.existsSync(path.join(projectDir, 'sandbox/sbxenv.yaml')));
    assert.ok(fs.existsSync(path.join(projectDir, 'scripts/verify-boundaries.mjs')));
    assert.ok(fs.existsSync(path.join(projectDir, '.agents/skills/project-bootstrap/SKILL.md')));
    assert.equal(fs.existsSync(path.join(projectDir, 'tools/execution-history/config.mjs')), false);

    // verifyConfig deve passar sem execution-history
    const cfgRes = verifyConfig({ target: projectDir });
    assert.equal(cfgRes.status, 'PASS', JSON.stringify(cfgRes));

    // Customizar scaffold (AGENTS.md) e um arquivo managed (scripts/verify-boundaries.mjs)
    const agentsPath = path.join(projectDir, 'AGENTS.md');
    fs.appendFileSync(agentsPath, '\n<!-- custom-scaffold -->\n');
    const managedPath = path.join(projectDir, 'scripts/verify-boundaries.mjs');
    const originalManaged = fs.readFileSync(managedPath, 'utf8');
    fs.appendFileSync(managedPath, '\n// local edit\n');

    // 3. --update deve bloquear por LOCAL_MODIFICATION_DETECTED sem sobrescrever nada
    const blockedUpdate = runStarterKitInit({
      target: projectDir,
      mode: 'update',
      sourceRoot: DIST_ROOT,
      backupDir,
    });
    assert.equal(blockedUpdate.ok, false);
    assert.ok(blockedUpdate.errors.some((e) => e.startsWith('LOCAL_MODIFICATION_DETECTED:')));
    assert.ok(fs.readFileSync(agentsPath, 'utf8').includes('custom-scaffold'));

    // Restaurar arquivo managed manualmente e rodar --update limpo
    fs.writeFileSync(managedPath, originalManaged, 'utf8');
    const cleanUpdate = runStarterKitInit({
      target: projectDir,
      mode: 'update',
      sourceRoot: DIST_ROOT,
      backupDir,
    });
    assert.equal(cleanUpdate.ok, true);
    // Scaffold preservado
    assert.ok(fs.readFileSync(agentsPath, 'utf8').includes('custom-scaffold'));

    // 4. --remove remove apenas managed e preserva scaffold
    const removeRes = runStarterKitInit({
      target: projectDir,
      mode: 'remove',
      sourceRoot: DIST_ROOT,
      backupDir,
    });
    assert.equal(removeRes.ok, true);
    assert.equal(fs.existsSync(managedPath), false);
    assert.ok(fs.existsSync(agentsPath));

    // 5. --rollback restaura o estado anterior ao remove
    const rollbackRes = runStarterKitInit({
      target: projectDir,
      mode: 'rollback',
      backupDir,
      rollbackId: removeRes.backupId,
    });
    assert.equal(rollbackRes.ok, true);
    assert.ok(fs.existsSync(managedPath));
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('synthetic consumer without execution-history or Docker runs verify-all.mjs --profile consumer cleanly', () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'eh-sk-consumer-run-'));
  try {
    const projectDir = path.join(base, 'fma-only-consumer');
    const backupDir = path.join(base, 'backups');
    fs.mkdirSync(projectDir, { recursive: true });

    const applyRes = runStarterKitInit({
      target: projectDir,
      mode: 'apply',
      modules: 'base,fma,validation',
      gitInit: true,
      sourceRoot: DIST_ROOT,
      backupDir,
    });
    assert.equal(applyRes.ok, true, JSON.stringify(applyRes));
    assert.ok(fs.existsSync(path.join(projectDir, 'fma.config.json')));
    assert.ok(fs.existsSync(path.join(projectDir, 'tools', 'platform', 'index.mjs')));

    // Cria app FMA válida dentro do consumidor
    const src = path.join(projectDir, 'apps', 'api', 'src');
    fs.mkdirSync(path.join(src, 'app'), { recursive: true });
    fs.mkdirSync(path.join(src, 'platform'), { recursive: true });
    fs.mkdirSync(path.join(src, 'features', 'health'), { recursive: true });
    fs.writeFileSync(path.join(src, 'platform', 'clock.mjs'), 'export const now = () => Date.now();\n');
    fs.writeFileSync(path.join(src, 'features', 'health', 'index.mjs'), 'import { now } from "../../platform/clock.mjs";\nexport const ping = () => ({ ok: true, ts: now() });\n');
    fs.writeFileSync(path.join(src, 'app', 'main.mjs'), 'import { ping } from "../features/health/index.mjs";\nexport { ping };\n');

    const verifyRes = spawnSync(
      process.execPath,
      ['scripts/verify-all.mjs', '--target', projectDir, '--profile', 'consumer'],
      { cwd: projectDir, encoding: 'utf8' },
    );
    assert.equal(verifyRes.status, 0, verifyRes.stdout + verifyRes.stderr);
    const json = JSON.parse(verifyRes.stdout);
    assert.equal(json.status, 'PASS');
    assert.equal(json.gates['QG-ARCH'].status, 'PASS');
    assert.equal(json.gates['QG-CFG'].status, 'PASS');
    assert.equal(json.gates['QG-CONT'].status, 'NOT_APPLICABLE');
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});
