/**
 * @fileoverview Testes dos 6 verificadores e integridade da distribuição `dist/starter-kit/`.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { verifyConfig } from '../../scripts/verify-config.mjs';
import { verifyDistributions } from '../../scripts/verify-distributions.mjs';
import { verifyPortability } from '../../scripts/verify-portability.mjs';
import { verifyTemplate } from '../../scripts/verify-template.mjs';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const DIST_ROOT = path.join(REPO_ROOT, 'dist', 'starter-kit');

test('all repository-level verifiers PASS on ExecutionInvestigation and dist/starter-kit/', () => {
  const cfg = verifyConfig({ target: REPO_ROOT });
  assert.equal(cfg.status, 'PASS', JSON.stringify(cfg));

  const port = verifyPortability({ target: REPO_ROOT });
  assert.equal(port.status, 'PASS', JSON.stringify(port));

  const dist = verifyDistributions({ target: REPO_ROOT });
  assert.equal(dist.status, 'PASS', JSON.stringify(dist));

  const tpl = verifyTemplate({ target: DIST_ROOT });
  assert.equal(tpl.status, 'PASS', JSON.stringify(tpl));
});

test('negative metaverification: extra file, altered byte, missing file, personal path, and inspector leak in template are all caught', () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'eh-dist-neg-'));
  try {
    const distCopy = path.join(base, 'dist-copy');
    fs.cpSync(DIST_ROOT, distCopy, { recursive: true });

    // 1. Extra file in distribution
    fs.writeFileSync(path.join(distCopy, 'unexpected.txt'), 'intruder');
    const extraRes = verifyDistributions({ target: REPO_ROOT, distDir: distCopy });
    assert.equal(extraRes.status, 'FAIL');
    assert.ok(extraRes.errors.some((e) => e.includes('UNEXPECTED_EXTRA_DIST_FILE:unexpected.txt')));
    fs.rmSync(path.join(distCopy, 'unexpected.txt'));

    // 2. Altered byte in distribution
    const cfgModPath = path.join(distCopy, 'tools/execution-history/config.mjs');
    fs.appendFileSync(cfgModPath, '\n// tampered\n');
    const alterRes = verifyDistributions({ target: REPO_ROOT, distDir: distCopy });
    assert.equal(alterRes.status, 'FAIL');
    assert.ok(alterRes.errors.some((e) => e.includes('DIST_HASH_MISMATCH')));

    // 3. Missing file in distribution
    fs.rmSync(cfgModPath);
    const missRes = verifyDistributions({ target: REPO_ROOT, distDir: distCopy });
    assert.equal(missRes.status, 'FAIL');
    assert.ok(missRes.errors.some((e) => e.includes('MISSING_DIST_FILE')));

    // 4. Personal path leak caught by verify-portability
    const portDir = path.join(base, 'port-leak');
    fs.mkdirSync(portDir, { recursive: true });
    fs.writeFileSync(path.join(portDir, 'leak.mjs'), 'const p = "/home/alice/secret";\n');
    const portRes = verifyPortability({ target: portDir });
    assert.equal(portRes.status, 'FAIL');
    assert.equal(portRes.findings[0].type, 'PERSONAL_PATH');

    // 5. Inspector binary leaked into template caught by verify-template
    const tplCopy = path.join(base, 'tpl-copy');
    fs.cpSync(DIST_ROOT, tplCopy, { recursive: true });
    fs.mkdirSync(path.join(tplCopy, 'bin'), { recursive: true });
    fs.writeFileSync(path.join(tplCopy, 'bin', 'eh-inspect.mjs'), '// leaked');
    const tplRes = verifyTemplate({ target: tplCopy });
    assert.equal(tplRes.status, 'FAIL');
    assert.ok(tplRes.errors.includes('FORBIDDEN_PATH_PRESENT:bin/eh-inspect.mjs'));

    // 6. Local coupling markers inside allowed script, config, and forbidden launcher dir are caught
    const leakCopy = path.join(base, 'tpl-local-leak');
    fs.cpSync(DIST_ROOT, leakCopy, { recursive: true });
    fs.appendFileSync(path.join(leakCopy, 'scripts/history/on-stop.mjs'), '\n// leak: EH_SESSION_SCOPE\n');
    fs.appendFileSync(path.join(leakCopy, 'SETUP.md'), '\n<!-- ambiente-on-stop -->\n');
    fs.mkdirSync(path.join(leakCopy, 'tools/launcher'), { recursive: true });
    fs.writeFileSync(path.join(leakCopy, 'tools/launcher/index.mjs'), '// leaked launcher\n');
    const leakRes = verifyTemplate({ target: leakCopy });
    assert.equal(leakRes.status, 'FAIL');
    assert.ok(leakRes.errors.includes('FORBIDDEN_PATH_PRESENT:tools/launcher'));
    assert.ok(leakRes.errors.includes('LOCAL_COUPLING:scripts/history/on-stop.mjs'));
    assert.ok(leakRes.errors.includes('LOCAL_COUPLING:SETUP.md'));

    // 7. Legitimate ~/.ambiente guard in tools/sandbox/manager.mjs remains PASS
    const sandboxMgrPath = path.join(DIST_ROOT, 'tools/sandbox/manager.mjs');
    assert.equal(fs.existsSync(sandboxMgrPath), true);
    assert.ok(fs.readFileSync(sandboxMgrPath, 'utf8').includes('.ambiente'));
    assert.equal(verifyTemplate({ target: DIST_ROOT }).status, 'PASS');
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('distributed core copy in dist/starter-kit/tools/execution-history/ passes core invariants directly', async () => {
  const { sanitizeString } = await import(path.join(DIST_ROOT, 'tools/execution-history/processing/sanitizer.mjs'));
  const { resolveBootstrapConfig, validateBootstrapConfig } = await import(path.join(DIST_ROOT, 'tools/execution-history/config.mjs'));

  const san = sanitizeString('password="hello world"');
  assert.equal(san.sanitized, 'password="[REDACTED:SECRET_VALUE]"');

  const cfg = resolveBootstrapConfig({ expectedWorkspaceRoot: DIST_ROOT, noMirror: true });
  assert.equal(validateBootstrapConfig(cfg).valid, true);
  assert.equal(cfg.mirrorDir, null);
});
