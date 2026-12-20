/**
 * @fileoverview Testes do investigador multi-diretório (`bin/eh-inspect.mjs`) e workspaces indisponíveis.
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
const INSPECTOR_BIN = path.join(REPO_ROOT, 'bin', 'eh-inspect.mjs');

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
        const hash = crypto.createHash('sha256').update(fs.readFileSync(full)).digest('hex');
        entries.push({ rel, type: 'file', sha256: hash });
      }
    }
  };
  walk(dir);
  return entries;
}

function runInspector(args, envOverrides = {}) {
  return spawnSync(process.execPath, [INSPECTOR_BIN, ...args], {
    encoding: 'utf8',
    env: { ...process.env, ...envOverrides },
  });
}

test('eh-inspector: --list-workspaces, isolated --workspace, joint investigation preserving origins, and zero mutation on targets', () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'eh-insp-multi-'));
  try {
    const wsA = path.join(base, 'team-a', 'service');
    const wsB = path.join(base, 'team-b', 'service');
    const src = path.join(base, 'provider-src');
    const outDir = path.join(base, 'external-out');
    fs.mkdirSync(wsA, { recursive: true });
    fs.mkdirSync(wsB, { recursive: true });
    fs.writeFileSync(path.join(wsA, 'README.md'), 'Project A\n');
    fs.writeFileSync(path.join(wsB, 'README.md'), 'Project B\n');

    const snapABefore = snapshotTree(wsA);
    const snapBBefore = snapshotTree(wsB);

    const logsA = path.join(src, 'brain', 'conv-a-1', '.system_generated', 'logs');
    const logsB = path.join(src, 'brain', 'conv-b-1', '.system_generated', 'logs');
    fs.mkdirSync(logsA, { recursive: true });
    fs.mkdirSync(logsB, { recursive: true });
    fs.writeFileSync(
      path.join(logsA, 'transcript_full.jsonl'),
      JSON.stringify({ step_index: 0, type: 'USER_INPUT', created_at: '2026-12-20T10:00:00Z', content: 'In A' }) + '\n',
    );
    fs.writeFileSync(
      path.join(logsB, 'transcript_full.jsonl'),
      JSON.stringify({ step_index: 0, type: 'USER_INPUT', created_at: '2026-12-20T11:00:00Z', content: 'In B' }) + '\n',
    );
    fs.writeFileSync(
      path.join(src, 'history.jsonl'),
      [
        JSON.stringify({ workspace: wsA, conversationId: 'conv-a-1', timestamp: 1000 }),
        JSON.stringify({ workspace: wsB, conversationId: 'conv-b-1', timestamp: 2000 }),
      ].join('\n') + '\n',
    );

    const listWs = runInspector(['--list-workspaces', '--provider-source-root', src]);
    assert.equal(listWs.status, 0);
    const wsReport = JSON.parse(listWs.stdout);
    assert.equal(wsReport.workspaces.length, 2);
    assert.notEqual(wsReport.workspaces[0].projectId, wsReport.workspaces[1].projectId);

    // Joint investigation preserves each origin separately
    const joint = runInspector(['--workspace', wsA, '--workspace', wsB, '--list', '--provider-source-root', src]);
    assert.equal(joint.status, 0);
    const jointData = JSON.parse(joint.stdout);
    assert.equal(jointData.jointInvestigation, true);
    assert.equal(jointData.origins.length, 2);
    assert.equal(jointData.origins[0].conversations[0].conversationId, 'conv-a-1');
    assert.equal(jointData.origins[1].conversations[0].conversationId, 'conv-b-1');
    assert.notEqual(jointData.origins[0].projectId, jointData.origins[1].projectId);

    // Export to external --output-dir without touching wsA
    const expRes = runInspector([
      '--workspace',
      wsA,
      '--export',
      'conv-a-1',
      '--output-dir',
      outDir,
      '--provider-source-root',
      src,
    ]);
    assert.equal(expRes.status, 0);
    const expData = JSON.parse(expRes.stdout);
    assert.equal(expData.ok, true);
    assert.equal(expData.states.mirror, 'NOT_APPLICABLE');
    assert.equal(expData.inspectorOrigin.mirrorDisabled, true);
    assert.ok(fs.existsSync(expData.persistence.centralMdPath));
    assert.ok(expData.persistence.centralMdPath.startsWith(outDir));

    // Prove zero mutation on both targets via structure + SHA-256
    assert.deepEqual(snapshotTree(wsA), snapABefore);
    assert.deepEqual(snapshotTree(wsB), snapBBefore);
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('eh-inspector: unreachable workspace (NOT_FOUND & ACCESS_DENIED) marks WORKSPACE_UNREACHABLE, distinguishes textual match, never auto-associates, and allows external export', () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'eh-insp-unreach-'));
  const lockedDir = path.join(base, 'locked-ws');
  try {
    const missingWs = path.join(base, 'moved-or-deleted-ws');
    const src = path.join(base, 'src');
    const outDir = path.join(base, 'out');
    const logs = path.join(src, 'brain', 'conv-gone-1', '.system_generated', 'logs');
    fs.mkdirSync(logs, { recursive: true });
    fs.writeFileSync(
      path.join(logs, 'transcript_full.jsonl'),
      JSON.stringify({ step_index: 0, type: 'USER_INPUT', created_at: '2026-12-20T12:00:00Z', content: 'Historical session' }) + '\n',
    );

    fs.mkdirSync(lockedDir, { recursive: true });
    const lockedChild = path.join(lockedDir, 'inner');
    fs.mkdirSync(lockedChild, { recursive: true });

    fs.writeFileSync(
      path.join(src, 'history.jsonl'),
      [
        JSON.stringify({ workspace: missingWs, conversationId: 'conv-gone-1', timestamp: 3000 }),
        JSON.stringify({ workspace: lockedChild, conversationId: 'conv-lock-1', timestamp: 2000 }),
      ].join('\n') + '\n',
    );

    // 1. Missing workspace (ENOENT -> NOT_FOUND)
    const listMissing = runInspector(['--workspace', missingWs, '--list', '--provider-source-root', src]);
    assert.equal(listMissing.status, 0);
    const missingData = JSON.parse(listMissing.stdout);
    assert.equal(missingData.workspaceStatus, 'WORKSPACE_UNREACHABLE');
    assert.equal(missingData.unreachableReason, 'NOT_FOUND');
    assert.equal(missingData.matchConfidence, 'HISTORICAL_PATH_TEXTUAL');
    assert.equal(missingData.canonicalWorkspaceRoot, null);
    assert.equal(missingData.conversations[0].conversationId, 'conv-gone-1');

    // External export allowed for unreachable workspace
    const expMissing = runInspector([
      '--workspace',
      missingWs,
      '--export',
      'conv-gone-1',
      '--output-dir',
      outDir,
      '--provider-source-root',
      src,
    ]);
    assert.equal(expMissing.status, 0);
    const expData = JSON.parse(expMissing.stdout);
    assert.equal(expData.ok, true);
    assert.equal(expData.inspectorOrigin.workspaceStatus, 'WORKSPACE_UNREACHABLE');
    assert.equal(expData.inspectorOrigin.matchConfidence, 'HISTORICAL_PATH_TEXTUAL');

    // 2. Access denied (EACCES -> ACCESS_DENIED) when not running as root
    if (typeof process.getuid === 'function' && process.getuid() !== 0) {
      fs.chmodSync(lockedDir, 0o000);
      const listLocked = runInspector(['--workspace', lockedChild, '--list', '--provider-source-root', src]);
      assert.equal(listLocked.status, 0);
      const lockedData = JSON.parse(listLocked.stdout);
      assert.equal(lockedData.workspaceStatus, 'WORKSPACE_UNREACHABLE');
      assert.equal(lockedData.unreachableReason, 'ACCESS_DENIED');
      assert.equal(lockedData.matchConfidence, 'HISTORICAL_PATH_TEXTUAL');
    }
  } finally {
    try {
      fs.chmodSync(lockedDir, 0o700);
    } catch {
      // Ignore cleanup errors
    }
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('eh-inspector: --export without --output-dir exports by default to ~/Documentos/ExecutionHistory/<directoryKey> without mutating target', () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'eh-insp-default-central-'));
  try {
    const fakeHome = path.join(base, 'home');
    const ws = path.join(base, 'my-target-repo');
    const src = path.join(base, 'src');
    fs.mkdirSync(fakeHome, { recursive: true });
    fs.mkdirSync(ws, { recursive: true });
    fs.writeFileSync(path.join(ws, 'app.txt'), 'keep untouched\n');
    const beforeSnap = snapshotTree(ws);

    const logs = path.join(src, 'brain', 'conv-def-1', '.system_generated', 'logs');
    fs.mkdirSync(logs, { recursive: true });
    fs.writeFileSync(
      path.join(logs, 'transcript_full.jsonl'),
      JSON.stringify({ step_index: 0, type: 'USER_INPUT', created_at: '2026-12-20T14:00:00Z', content: 'Default central export' }) + '\n',
    );
    fs.writeFileSync(
      path.join(src, 'history.jsonl'),
      JSON.stringify({ workspace: ws, conversationId: 'conv-def-1', timestamp: 4000 }) + '\n',
    );

    const env = {
      HOME: fakeHome,
      XDG_DATA_HOME: path.join(fakeHome, '.local', 'share'),
      EH_CENTRAL_DIR: '',
      EH_STATE_DIR: '',
      EH_MIRROR_DIR: '',
    };

    const expRes = runInspector(['--workspace', ws, '--export', 'conv-def-1', '--provider-source-root', src], env);
    assert.equal(expRes.status, 0, expRes.stderr);
    const expData = JSON.parse(expRes.stdout);
    assert.equal(expData.ok, true);
    assert.equal(expData.inspectorOrigin.mirrorDisabled, true);
    assert.ok(expData.persistence.centralMdPath.startsWith(path.join(fakeHome, 'Documentos', 'ExecutionHistory')));
    assert.equal(fs.existsSync(expData.persistence.centralMdPath), true);

    // Subsequent --list sees it as EXPORTED from default stateDir
    const listRes = runInspector(['--workspace', ws, '--list', '--provider-source-root', src], env);
    assert.equal(listRes.status, 0);
    const listData = JSON.parse(listRes.stdout);
    assert.equal(listData.conversations[0].status, 'EXPORTED');

    // Target workspace remains untouched
    assert.deepEqual(snapshotTree(ws), beforeSnap);
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});
