/**
 * @fileoverview Testes de integração do instalador (`init.mjs`), `--doctor` e confinamento comportamental do Starter Kit.
 */

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const DIST_ROOT = path.join(REPO_ROOT, 'dist', 'starter-kit');
const INIT_SCRIPT = path.join(DIST_ROOT, 'scripts', 'history', 'init.mjs');
const CLI_SCRIPT = path.join(DIST_ROOT, 'scripts', 'history', 'cli.mjs');

function snapshotTree(dir) {
  const entries = [];
  if (!fs.existsSync(dir)) return entries;
  const walk = (cur) => {
    for (const name of fs.readdirSync(cur).sort()) {
      const full = path.join(cur, name);
      const st = fs.lstatSync(full);
      const rel = path.relative(dir, full);
      if (st.isDirectory()) {
        entries.push({ rel, type: 'dir' });
        walk(full);
      } else {
        entries.push({
          rel,
          type: 'file',
          sha256: crypto.createHash('sha256').update(fs.readFileSync(full)).digest('hex'),
        });
      }
    }
  };
  walk(dir);
  return entries;
}

function copyStarterKitTo(targetDir) {
  fs.cpSync(path.join(DIST_ROOT, 'tools'), path.join(targetDir, 'tools'), { recursive: true });
  fs.cpSync(path.join(DIST_ROOT, 'scripts'), path.join(targetDir, 'scripts'), { recursive: true });
}

test('init.mjs --plan writes nothing and --apply installs cleanly in empty project without package.json', () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'eh-init-empty-'));
  try {
    const projectDir = path.join(base, 'python-app');
    fs.mkdirSync(projectDir, { recursive: true });
    copyStarterKitTo(projectDir);

    const before = snapshotTree(projectDir);
    const planRes = spawnSync(process.execPath, [path.join(projectDir, 'scripts/history/init.mjs'), '--plan', '--target', projectDir], {
      encoding: 'utf8',
    });
    assert.equal(planRes.status, 0);
    assert.deepEqual(snapshotTree(projectDir), before);

    const applyRes = spawnSync(process.execPath, [path.join(projectDir, 'scripts/history/init.mjs'), '--apply', '--target', projectDir], {
      encoding: 'utf8',
    });
    assert.equal(applyRes.status, 0);
    assert.equal(fs.existsSync(path.join(projectDir, 'package.json')), false);
    assert.equal(fs.existsSync(path.join(projectDir, 'execution-history.config.json')), true);
    assert.equal(fs.existsSync(path.join(projectDir, '.agents', 'hooks.json')), true);
    assert.match(fs.readFileSync(path.join(projectDir, '.gitignore'), 'utf8'), /records\/execution-history\//);

    // Doctor must pass
    const docRes = spawnSync(process.execPath, [path.join(projectDir, 'scripts/history/cli.mjs'), '--doctor', '--workspace', projectDir], {
      encoding: 'utf8',
    });
    assert.equal(docRes.status, 0);
    const doc = JSON.parse(docRes.stdout);
    assert.equal(doc.ok, true);
    assert.equal(doc.nodeSupported, true);
    assert.equal(doc.hooksJsonValid, true);
    assert.equal(doc.hookHandlerFound, true);

    // Second --apply is idempotent
    const afterFirst = snapshotTree(projectDir);
    const apply2 = spawnSync(process.execPath, [path.join(projectDir, 'scripts/history/init.mjs'), '--apply', '--target', projectDir], {
      encoding: 'utf8',
    });
    assert.equal(apply2.status, 0);
    assert.deepEqual(snapshotTree(projectDir), afterFirst);
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('init.mjs preserves third-party hooks/scripts, aborts on invalid hooks.json, rolls back on partial failure, and --remove preserves central histories', () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'eh-init-preserve-'));
  try {
    const projectDir = path.join(base, 'node-app');
    const centralDir = path.join(base, 'central');
    fs.mkdirSync(path.join(projectDir, '.agents'), { recursive: true });
    fs.mkdirSync(centralDir, { recursive: true });
    fs.writeFileSync(path.join(centralDir, 'important-history.md'), '# Keep me\n');
    copyStarterKitTo(projectDir);

    // Invalid JSON in hooks.json -> must abort before writing anything
    fs.writeFileSync(path.join(projectDir, '.agents', 'hooks.json'), '{broken-json');
    const badApply = spawnSync(process.execPath, [path.join(projectDir, 'scripts/history/init.mjs'), '--apply', '--target', projectDir], {
      encoding: 'utf8',
    });
    assert.notEqual(badApply.status, 0);
    assert.equal(fs.existsSync(path.join(projectDir, 'execution-history.config.json')), false);

    // Valid third-party hooks & package.json
    const thirdPartyHooks = { 'other-tool': { Stop: [{ type: 'command', command: 'echo ok' }] } };
    fs.writeFileSync(path.join(projectDir, '.agents', 'hooks.json'), JSON.stringify(thirdPartyHooks, null, 2));
    fs.writeFileSync(path.join(projectDir, 'package.json'), JSON.stringify({ name: 'node-app', scripts: { test: 'echo ok' } }, null, 2));
    fs.writeFileSync(path.join(projectDir, '.gitignore'), 'node_modules/\n');

    // Rollback on simulated partial failure
    const beforeFault = snapshotTree(projectDir);
    const faultApply = spawnSync(
      process.execPath,
      [path.join(projectDir, 'scripts/history/init.mjs'), '--apply', '--target', projectDir, '--simulate-fault', 'AFTER_MANIFEST'],
      { encoding: 'utf8' },
    );
    assert.notEqual(faultApply.status, 0);
    assert.equal(JSON.parse(faultApply.stdout).rolledBack, true);
    assert.deepEqual(snapshotTree(projectDir), beforeFault);

    // Clean apply
    const okApply = spawnSync(process.execPath, [path.join(projectDir, 'scripts/history/init.mjs'), '--apply', '--target', projectDir], {
      encoding: 'utf8',
    });
    assert.equal(okApply.status, 0);
    const mergedHooks = JSON.parse(fs.readFileSync(path.join(projectDir, '.agents', 'hooks.json'), 'utf8'));
    assert.ok(mergedHooks['other-tool']);
    assert.ok(mergedHooks['execution-history-bootstrap']);
    const mergedPkg = JSON.parse(fs.readFileSync(path.join(projectDir, 'package.json'), 'utf8'));
    assert.equal(mergedPkg.scripts.test, 'echo ok');
    assert.ok(mergedPkg.scripts['history:doctor']);

    // Remove preserves third-party configs and central histories
    const remRes = spawnSync(process.execPath, [path.join(projectDir, 'scripts/history/init.mjs'), '--remove', '--target', projectDir], {
      encoding: 'utf8',
    });
    assert.equal(remRes.status, 0);
    assert.equal(fs.existsSync(path.join(projectDir, 'execution-history.config.json')), false);
    const afterRemoveHooks = JSON.parse(fs.readFileSync(path.join(projectDir, '.agents', 'hooks.json'), 'utf8'));
    assert.ok(afterRemoveHooks['other-tool']);
    assert.equal(afterRemoveHooks['execution-history-bootstrap'], undefined);
    const afterRemovePkg = JSON.parse(fs.readFileSync(path.join(projectDir, 'package.json'), 'utf8'));
    assert.equal(afterRemovePkg.scripts.test, 'echo ok');
    assert.equal(afterRemovePkg.scripts['history:doctor'], undefined);
    assert.equal(fs.existsSync(path.join(centralDir, 'important-history.md')), true);
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('behavioral confinement: Starter Kit CLI never leaks or incorporates sessions from foreign projects', () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'eh-boundary-'));
  try {
    const projectA = path.join(base, 'proj-a');
    const projectB = path.join(base, 'proj-b');
    const src = path.join(base, 'src');
    fs.mkdirSync(projectA, { recursive: true });
    fs.mkdirSync(projectB, { recursive: true });
    fs.mkdirSync(path.join(src, 'brain', 'conv-a', '.system_generated', 'logs'), { recursive: true });
    fs.mkdirSync(path.join(src, 'brain', 'conv-b', '.system_generated', 'logs'), { recursive: true });
    fs.writeFileSync(path.join(src, 'brain', 'conv-a', '.system_generated', 'logs', 'transcript_full.jsonl'), '');
    fs.writeFileSync(path.join(src, 'brain', 'conv-b', '.system_generated', 'logs', 'transcript_full.jsonl'), '');
    fs.writeFileSync(
      path.join(src, 'history.jsonl'),
      [
        JSON.stringify({ workspace: projectA, conversationId: 'conv-a', timestamp: 1000 }),
        JSON.stringify({ workspace: projectB, conversationId: 'conv-b', timestamp: 2000 }),
      ].join('\n') + '\n',
    );

    const listRes = spawnSync(
      process.execPath,
      [CLI_SCRIPT, '--list', '--workspace', projectA, '--provider-source-root', src, '--state-dir', path.join(base, 'state')],
      { encoding: 'utf8' },
    );
    assert.equal(listRes.status, 0);
    const data = JSON.parse(listRes.stdout);
    assert.equal(data.conversations.length, 1);
    assert.equal(data.conversations[0].conversationId, 'conv-a');

    // Inspecting foreign conversation must fail
    const inspForeign = spawnSync(
      process.execPath,
      [CLI_SCRIPT, '--inspect', 'conv-b', '--workspace', projectA, '--provider-source-root', src, '--state-dir', path.join(base, 'state')],
      { encoding: 'utf8' },
    );
    assert.notEqual(inspForeign.status, 0);
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});
