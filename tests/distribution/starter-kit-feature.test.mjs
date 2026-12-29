/**
 * @fileoverview Testes da feature FMA `tools/starter-kit/` e entregas da Onda 2 (`W2-D1`..`W2-D4`).
 */

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  buildStarterKit,
  migrateLocalManifest,
  parseModules,
  resolveModuleDependencies,
  runStarterKitInit,
} from '../../tools/starter-kit/index.mjs';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const DIST_ROOT = path.join(REPO_ROOT, 'dist', 'starter-kit');

test('tools/starter-kit/index.mjs exposes public FMA API and bin/dev-base.mjs has zero scripts/ imports', () => {
  assert.equal(typeof buildStarterKit, 'function');
  assert.equal(typeof runStarterKitInit, 'function');
  assert.deepEqual(parseModules('base, fma'), ['base', 'fma']);
  assert.ok(resolveModuleDependencies(['sandbox']).resolvedModules.includes('validation'));
  assert.equal(migrateLocalManifest({ coreVersion: '0.3.0-native' }).schemaVersion, '1.0');

  const devBaseSrc = fs.readFileSync(path.join(REPO_ROOT, 'bin', 'dev-base.mjs'), 'utf8');
  assert.equal(/from\s+['"][^'"]*scripts\//.test(devBaseSrc), false);
  assert.equal(devBaseSrc.includes('../tools/starter-kit/index.mjs'), true);
  assert.equal(fs.existsSync(path.join(REPO_ROOT, 'templates')), false);
});

test('W2-D4: dist/starter-kit includes stack-neutral runtime bootstrap contract and Host->SBX inspect script', () => {
  const runtimeSchemaPath = path.join(DIST_ROOT, 'templates', 'labs', 'schemas', 'lab-runtime.schema.json');
  const runtimeExamplePath = path.join(DIST_ROOT, 'modules', 'sandbox', 'labs', 'runtime.example.json');
  const inspectScriptPath = path.join(DIST_ROOT, 'modules', 'sandbox', 'scripts', 'sbx-inspect.sh');

  assert.equal(fs.existsSync(runtimeSchemaPath), true);
  assert.equal(fs.existsSync(runtimeExamplePath), true);
  assert.equal(fs.existsSync(inspectScriptPath), true);

  const exampleObj = JSON.parse(fs.readFileSync(runtimeExamplePath, 'utf8'));
  assert.equal(exampleObj.schemaVersion, '1.0');
  assert.equal(exampleObj.proxySafe, true);

  const sc = spawnSync('shellcheck', [inspectScriptPath], { encoding: 'utf8' });
  if (sc.error?.code !== 'ENOENT') {
    assert.equal(sc.status, 0, sc.stderr || sc.stdout);
  }
});

test('thin wrapper scripts/starter-kit/init.mjs runs --plan inside synthetic consumer without execution-history', () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'eh-sk-w2-consumer-'));
  try {
    const consumerDir = path.join(base, 'consumer-app');
    const backupDir = path.join(base, 'backups');
    fs.mkdirSync(consumerDir, { recursive: true });

    const applyRes = runStarterKitInit({
      target: consumerDir,
      mode: 'apply',
      modules: 'base,validation',
      sourceRoot: DIST_ROOT,
      backupDir,
    });
    assert.equal(applyRes.ok, true, JSON.stringify(applyRes));
    assert.equal(fs.existsSync(path.join(consumerDir, 'tools', 'starter-kit', 'index.mjs')), true);
    assert.equal(fs.existsSync(path.join(consumerDir, 'tools', 'execution-history', 'index.mjs')), false);

    const planCli = spawnSync(
      process.execPath,
      [
        path.join(consumerDir, 'scripts', 'starter-kit', 'init.mjs'),
        '--plan',
        '--target',
        consumerDir,
        '--modules',
        'base,validation',
        '--source',
        DIST_ROOT,
      ],
      { cwd: consumerDir, encoding: 'utf8' },
    );
    assert.equal(planCli.status, 0, planCli.stderr || planCli.stdout);
    const parsed = JSON.parse(planCli.stdout);
    assert.equal(parsed.ok, true);
    assert.equal(parsed.mode, 'plan');
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});
