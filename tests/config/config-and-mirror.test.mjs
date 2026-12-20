/**
 * @fileoverview Testes de configuração em 4 níveis, diretórios homônimos e espelho opcional.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { resolveBootstrapConfig, validateBootstrapConfig } from '../../tools/execution-history/config.mjs';
import { planFormatAndNamingMigration } from '../../tools/execution-history/migration.mjs';
import { runBootstrapPipeline } from '../../tools/execution-history/pipeline.mjs';
import { reorganizeLegacyLayout } from '../../tools/execution-history/reorganize.mjs';
import { reconcileStorage } from '../../tools/execution-history/storage/reconciler.mjs';
import { verifyBootstrapStorage } from '../../tools/execution-history/storage/verifier.mjs';

test('4-level precedence (CLI/options > env > manifest > deterministic derivation) and CWD independence', () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'eh-cfg-prec-'));
  const prevCwd = process.cwd();
  const prevEnv = { ...process.env };
  try {
    const ws = path.join(base, 'MyApp');
    fs.mkdirSync(ws, { recursive: true });
    fs.writeFileSync(
      path.join(ws, 'execution-history.config.json'),
      JSON.stringify({
        schemaVersion: '1.0',
        projectName: 'FromManifest',
        projectIdentifier: 'from-manifest',
        directoryKey: 'FromManifest',
        timezone: 'UTC',
        capabilities: { localMirror: false },
      }),
    );

    // Run from unrelated cwd
    process.chdir(os.tmpdir());

    // Level 3: Manifest wins over derivation
    delete process.env.EH_PROJECT_NAME;
    delete process.env.EH_NO_MIRROR;
    delete process.env.EH_MIRROR_DIR;
    const cfgManifest = resolveBootstrapConfig({ expectedWorkspaceRoot: ws });
    assert.equal(cfgManifest.projectName, 'FromManifest');
    assert.equal(cfgManifest.timezone, 'UTC');
    assert.equal(cfgManifest.mirrorDir, null);
    assert.equal(cfgManifest.mirrorEnabled, false);

    // Level 2: Env wins over manifest
    process.env.EH_PROJECT_NAME = 'FromEnv';
    const cfgEnv = resolveBootstrapConfig({ expectedWorkspaceRoot: ws });
    assert.equal(cfgEnv.projectName, 'FromEnv');

    // Level 1: Explicit options win over env
    const cfgOpt = resolveBootstrapConfig({
      expectedWorkspaceRoot: ws,
      projectName: 'FromCLI',
      mirrorDir: path.join(base, 'custom-mirror'),
    });
    assert.equal(cfgOpt.projectName, 'FromCLI');
    assert.equal(cfgOpt.mirrorDir, path.join(base, 'custom-mirror'));
    assert.equal(cfgOpt.mirrorEnabled, true);
  } finally {
    process.chdir(prevCwd);
    for (const k of Object.keys(process.env)) {
      if (!(k in prevEnv)) delete process.env[k];
    }
    Object.assign(process.env, prevEnv);
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('homonymous directories derive distinct identities and storage paths without hardcoded ExecutionHistory', () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'eh-homonym-'));
  try {
    const appA = path.join(base, 'team-a', 'service');
    const appB = path.join(base, 'team-b', 'service');
    fs.mkdirSync(appA, { recursive: true });
    fs.mkdirSync(appB, { recursive: true });

    const cfgA = resolveBootstrapConfig({ expectedWorkspaceRoot: appA });
    const cfgB = resolveBootstrapConfig({ expectedWorkspaceRoot: appB });

    assert.notEqual(cfgA.projectIdentifier, cfgB.projectIdentifier);
    assert.notEqual(cfgA.directoryKey, cfgB.directoryKey);
    assert.notEqual(cfgA.centralDir, cfgB.centralDir);
    assert.notEqual(cfgA.stateDir, cfgB.stateDir);
    assert.ok(!cfgA.projectIdentifier.includes('execution-history'));
    assert.ok(!cfgA.directoryKey.includes('ExecutionHistory'));
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('conflicting mirror options (--no-mirror + --mirror-dir) are rejected by validateBootstrapConfig', () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'eh-mirror-conflict-'));
  try {
    const ws = path.join(base, 'ws');
    fs.mkdirSync(ws, { recursive: true });
    const cfg = resolveBootstrapConfig({
      expectedWorkspaceRoot: ws,
      noMirror: true,
      mirrorDir: path.join(base, 'mirror'),
    });
    const val = validateBootstrapConfig(cfg);
    assert.equal(val.valid, false);
    assert.ok(val.errors.includes('CONFLICTING_MIRROR_OPTIONS'));
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('optional mirror disabled (mirrorDir: null): persists central without mirror, verifier reports NOT_APPLICABLE on mirror and still FAILs on real central corruption', () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'eh-no-mirror-'));
  try {
    const ws = path.join(base, 'proj');
    const src = path.join(base, 'src');
    const central = path.join(base, 'central');
    const state = path.join(base, 'state');
    fs.mkdirSync(ws, { recursive: true });
    const logs = path.join(src, 'brain', 'conv-nm-1', '.system_generated', 'logs');
    fs.mkdirSync(logs, { recursive: true });
    const tPath = path.join(logs, 'transcript_full.jsonl');
    fs.writeFileSync(
      tPath,
      JSON.stringify({ step_index: 0, type: 'USER_INPUT', created_at: '2026-12-20T10:00:00Z', content: 'Hello no mirror' }) + '\n',
    );
    fs.writeFileSync(
      path.join(src, 'history.jsonl'),
      JSON.stringify({ workspace: ws, conversationId: 'conv-nm-1', timestamp: 1797760800000 }) + '\n',
    );

    const config = resolveBootstrapConfig({
      expectedWorkspaceRoot: ws,
      centralDir: central,
      stateDir: state,
      allowedSourceRoots: [src],
      noMirror: true,
    });
    assert.equal(config.mirrorDir, null);
    assert.equal(config.mirrorEnabled, false);
    assert.equal(validateBootstrapConfig(config).valid, true);

    const res = runBootstrapPipeline({
      payload: {
        conversationId: 'conv-nm-1',
        workspacePaths: [ws],
        transcriptPath: tPath,
        fullyIdle: true,
      },
      config,
      dryRun: false,
    });
    assert.equal(res.ok, true);
    assert.equal(res.states.mirror, 'NOT_APPLICABLE');
    assert.equal(fs.existsSync(path.join(ws, 'records')), false);
    assert.equal(fs.existsSync(path.join(central, 'index.md')), true);
    assert.equal(fs.existsSync(path.join(central, 'latest.md')), true);

    const verifyOk = verifyBootstrapStorage({ config, checkCoverage: true });
    assert.equal(verifyOk.ok, true);
    assert.equal(verifyOk.mirrorCheck.status, 'NOT_APPLICABLE');
    assert.equal(verifyOk.conversations[0].physicalMirror, 'NOT_APPLICABLE');
    assert.equal(verifyOk.conversations[0].structuralMirror, 'NOT_APPLICABLE');

    const rec = reconcileStorage({ config, apply: false });
    assert.equal(rec.ok, true);

    const migPlan = planFormatAndNamingMigration({ config });
    assert.equal(migPlan.ok, true);

    const reorg = reorganizeLegacyLayout({ config, apply: false });
    assert.equal(reorg.ok, true);

    // Real failure in central must still FAIL even with mirror disabled
    fs.writeFileSync(res.persistence.centralMdPath, '# Tampered\n', 'utf8');
    const verifyFail = verifyBootstrapStorage({ config, checkCoverage: true });
    assert.equal(verifyFail.ok, false);
    assert.equal(verifyFail.mirrorCheck.status, 'NOT_APPLICABLE');
    assert.ok(verifyFail.conversations[0].errors.includes('CENTRAL_PHYSICAL_HASH_MISMATCH'));
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});
