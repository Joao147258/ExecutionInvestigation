/**
 * @fileoverview Testes dos Quality Gates (`QG-CFG` .. `QG-PUB`) e perfis de `verify-all.mjs`.
 */

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { verifyContainers } from '../../scripts/verify-containers.mjs';
import { verifyDocs } from '../../scripts/verify-docs.mjs';
import { verifyHarness } from '../../scripts/verify-harness.mjs';
import { verifyPublication } from '../../scripts/verify-publication.mjs';
import { verifySecurity } from '../../scripts/verify-security.mjs';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

test('verify-all.mjs --profile fast passes on ExecutionInvestigation and release rejects --skip-tests', () => {
  const fastRes = spawnSync(
    process.execPath,
    ['scripts/verify-all.mjs', '--target', REPO_ROOT, '--profile', 'fast'],
    { cwd: REPO_ROOT, encoding: 'utf8' },
  );
  assert.equal(fastRes.status, 0, fastRes.stdout + fastRes.stderr);
  const fastJson = JSON.parse(fastRes.stdout);
  assert.equal(fastJson.status, 'PASS');
  assert.equal(fastJson.gates['QG-CFG'].status, 'PASS');
  assert.equal(fastJson.gates['QG-ARCH'].status, 'PASS');
  assert.equal(fastJson.gates['QG-CODE'].status, 'PASS');
  assert.equal(fastJson.gates['QG-PORT'].status, 'PASS');
  assert.equal(fastJson.gates['QG-SEC'].status, 'PASS');

  // Release com --skip-tests deve falhar por NOT_RUN
  const relSkipRes = spawnSync(
    process.execPath,
    ['scripts/verify-all.mjs', '--target', REPO_ROOT, '--profile', 'release', '--skip-tests'],
    { cwd: REPO_ROOT, encoding: 'utf8' },
  );
  assert.equal(relSkipRes.status, 1);
  const relSkipJson = JSON.parse(relSkipRes.stdout);
  assert.equal(relSkipJson.status, 'FAIL');
  assert.equal(relSkipJson.gates['QG-BEH'].status, 'NOT_RUN');
});

test('negative quality gates catch leaked secret, unsafe exec, broken doc link, invalid harness, bad Dockerfile, and missing pub files', () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'ie-qg-neg-'));
  try {
    // 1. Security: segredo sintético + interpolação shell
    fs.writeFileSync(path.join(base, 'leak.mjs'), 'const t = "ghp_1234567890abcdefghij123456";\nexec(`ls ${t}`);\n');
    const sec = verifySecurity({ target: base });
    assert.equal(sec.status, 'FAIL');
    assert.ok(sec.findings.some((f) => f.rule === 'GITHUB_TOKEN'));
    assert.ok(sec.findings.some((f) => f.rule === 'UNSAFE_SHELL_INTERPOLATION'));

    // 2. Docs: link quebrado + AGENTS.md ausente
    fs.writeFileSync(path.join(base, 'README.md'), '# Demo\n[Broken](./missing-doc.md)\n');
    const docs = verifyDocs({ target: base });
    assert.equal(docs.status, 'FAIL');
    assert.ok(docs.errors.some((e) => e.rule === 'MISSING_OR_EMPTY_DOC'));
    assert.ok(docs.errors.some((e) => e.rule === 'BROKEN_INTERNAL_LINK'));

    // 3. Harness: skill com nome divergente e placeholder
    fs.mkdirSync(path.join(base, '.agents', 'skills', 'bad-skill'), { recursive: true });
    fs.writeFileSync(
      path.join(base, '.agents', 'skills', 'bad-skill', 'SKILL.md'),
      '---\nname: wrong-name\ndescription: short\n---\n# Title\n[TODO]\n',
    );
    const harn = verifyHarness({ target: base });
    assert.equal(harn.status, 'FAIL');
    assert.ok(harn.errors.some((e) => e.rule === 'SKILL_NAME_MISMATCH'));
    assert.ok(harn.errors.some((e) => e.rule === 'SKILL_DESCRIPTION_LENGTH'));
    assert.ok(harn.errors.some((e) => e.rule === 'PLACEHOLDER_FOUND'));

    // 4. Containers: Dockerfile sem USER não-root e com segredo em ENV
    fs.writeFileSync(path.join(base, 'Dockerfile'), 'FROM node:24-alpine\nENV API_KEY=hardcoded\nCMD ["node"]\n');
    const cont = verifyContainers({ target: base });
    assert.equal(cont.status, 'FAIL');
    assert.ok(cont.errors.some((e) => e.rule === 'DOCKERFILE_NON_ROOT_USER_REQUIRED'));
    assert.ok(cont.errors.some((e) => e.rule === 'DOCKERFILE_HARDCODED_SECRET'));

    // 5. Publication: arquivos de governança ausentes
    const pub = verifyPublication({ target: base });
    assert.equal(pub.status, 'FAIL');
    assert.ok(pub.errors.some((e) => e.rule === 'MISSING_PUBLICATION_FILE'));

    // 6. Docs: âncora quebrada
    fs.writeFileSync(path.join(base, 'AGENTS.md'), '# Agents\n');
    fs.writeFileSync(path.join(base, 'README.md'), '# Demo\n[Broken anchor](#nonexistent-section)\n');
    const docsAnchor = verifyDocs({ target: base });
    assert.equal(docsAnchor.status, 'FAIL');
    assert.ok(docsAnchor.errors.some((e) => e.rule === 'BROKEN_INTERNAL_ANCHOR'));

    // 7. Harness: hooks.json apontando para script inexistente deve reprovar
    fs.writeFileSync(
      path.join(base, '.agents', 'hooks.json'),
      JSON.stringify({ 'execution-history-bootstrap': { Stop: [{ type: 'command', command: 'node ../scripts/missing-hook.mjs' }] } }),
    );
    const harnMissing = verifyHarness({ target: base });
    assert.equal(harnMissing.status, 'FAIL');
    assert.ok(harnMissing.errors.some((e) => e.rule === 'HOOK_SCRIPT_MISSING'));
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('verify-all.mjs rejects invalid --profile with BLOCKED and exit code 2', () => {
  const res = spawnSync(
    process.execPath,
    ['scripts/verify-all.mjs', '--target', REPO_ROOT, '--profile', 'unknown-profile'],
    { cwd: REPO_ROOT, encoding: 'utf8' },
  );
  assert.equal(res.status, 2);
  const json = JSON.parse(res.stdout);
  assert.equal(json.status, 'BLOCKED');
  assert.ok(json.errors.some((e) => e.startsWith('INVALID_PROFILE:')));
});
