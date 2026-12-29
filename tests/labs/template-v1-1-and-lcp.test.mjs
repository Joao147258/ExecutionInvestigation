/**
 * @fileoverview Testes da Fase 0: Template v1.1, perfis, interpolação tipada,
 * CommandLocals dinâmicos, LCP mínimo, reuso seguro e homologação com backend mock.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  buildEffectiveManifest,
  captureMinimalLcp,
  classifyLocalResource,
  createLab,
  evaluateSafeReuse,
  loadLabTemplate,
  planCommandLocals,
  planLab,
  removeLab,
  resolveLabPaths,
  resolveLabProfiles,
  validateEffectiveManifest,
  validateLabTemplate,
  validatePrivateParams,
  verifyLab,
} from '../../tools/labs/index.mjs';
import { createMockSbxBackend } from '../../tools/sandbox/index.mjs';

const REPO_ROOT = path.resolve(import.meta.dirname, '..', '..');

test('Template v1.1 single-repo-development é válido e preserva compatibilidade com v1.0', () => {
  const v11 = loadLabTemplate(path.join(REPO_ROOT, 'tools/labs/templates/single-repo-development/single-repo-development.lab.json'));
  assert.equal(v11.ok, true);
  assert.equal(v11.template.schemaVersion, '1.1');

  const v10 = loadLabTemplate(path.join(REPO_ROOT, 'tools/labs/templates/multi-project-merge/multi-project-merge.lab.json'));
  assert.equal(v10.ok, true);
  assert.equal(v10.template.schemaVersion, '1.0');

  const bad = validateLabTemplate({
    ...v11.template,
    commandLocals: { ...v11.template.commandLocals, inheritHostCommands: true },
  });
  assert.equal(bad.ok, false);
  assert.ok(bad.errors.includes('INHERIT_HOST_COMMANDS_FORBIDDEN'));
});

test('Validação em 3 estados + interpolação tipada de arrays e resourceOverrides em memória', () => {
  const v11 = loadLabTemplate(path.join(REPO_ROOT, 'tools/labs/templates/single-repo-development/single-repo-development.lab.json')).template;

  const privSpec = {
    template: 'single-repo-development',
    name: 'lab-demo',
    parameters: {
      PRIMARY_REPO_SOURCE: REPO_ROOT,
      PRIMARY_BASE_REF: 'main',
      CONFIGURATION_PROFILES: ['isolated-agent', 'development'],
      COMMANDLOCAL_PROFILES: ['core', 'antigravity', 'execution-investigation'],
      VALIDATION_PROFILE: 'execution-investigation',
    },
    resourceOverrides: { cpus: 4, memory: '6g' },
  };
  assert.equal(validatePrivateParams(privSpec).ok, true);

  const manifest = buildEffectiveManifest({
    publicTemplate: v11,
    privateParams: privSpec.parameters,
    resourceOverrides: privSpec.resourceOverrides,
    resolvedPaths: resolveLabPaths({}),
    labName: privSpec.name,
  });

  assert.equal(manifest.inMemoryOnly, true);
  assert.deepEqual(manifest.effective.configuration.profiles, ['isolated-agent', 'development']);
  assert.deepEqual(manifest.effective.commandLocals.profiles, ['core', 'antigravity', 'execution-investigation']);
  assert.deepEqual(manifest.effective.resources, { cpus: 4, memory: '6g' });
  assert.equal(validateEffectiveManifest(manifest.effective).ok, true);
});

test('CommandLocals resolve dinamicamente /workspace/repos/primary-core e bloqueia traversal', () => {
  const profiles = resolveLabProfiles({
    target: REPO_ROOT,
    configurationProfiles: ['isolated-agent', 'development'],
    commandLocalProfiles: ['core', 'execution-investigation'],
    validationProfile: 'execution-investigation',
  });
  assert.equal(profiles.ok, true);
  assert.equal(profiles.commands.length, 3);
  assert.equal(profiles.validationCommands.length, 4);

  const repoDirMap = new Map([['primary-core', '/workspace/repos/primary-core']]);
  const plan = planCommandLocals({ commands: profiles.commands, repoDirMap });
  assert.equal(plan.ok, true);
  assert.equal(plan.items[0].targetPath, '/workspace/repos/primary-core/bin/ambiente-launcher.mjs');

  const unsafe = planCommandLocals({
    commands: [{ name: 'bad', type: 'repository-entrypoint', repositoryId: 'primary-core', entrypoint: '../secret.mjs' }],
    repoDirMap,
  });
  assert.equal(unsafe.ok, false);
  assert.ok(unsafe.errors.some((e) => e.startsWith('UNSAFE_COMMAND_ENTRYPOINT:')));
});

test('LCP mínimo classifica 4 categorias e captura estado Git em modo read-only', () => {
  assert.equal(classifyLocalResource('.env'), 'restrito');
  assert.equal(classifyLocalResource('.local/planning/x.md'), 'restrito');
  assert.equal(classifyLocalResource('.local/planning/x.md', { allowlist: ['.local/planning/'] }), 'transferivel');
  assert.equal(classifyLocalResource('node_modules/pkg/index.js'), 'regeneravel');
  assert.equal(classifyLocalResource('bin/dev-base.mjs'), 'referenciavel');

  const lcp = captureMinimalLcp({ repoDir: REPO_ROOT, labId: 'lcp-test' });
  assert.equal(lcp.ok, true);
  assert.ok(lcp.manifest.head);
  assert.ok(lcp.manifest.hashes.stagedPatchSha256);
});

test('Reutilização segura (reuseExisting) retoma quando compatível e bloqueia quando diverge', () => {
  const existing = {
    labId: 'lab-demo',
    templateId: 'single-repo-development',
    templateVersion: '1.1',
    projectId: 'primary-core',
    configHash: 'abc123',
    provisioned: true,
    hasUnpreservedChanges: false,
  };
  assert.equal(evaluateSafeReuse({ existingState: existing, expected: existing }).action, 'REUSE');

  const diverged = evaluateSafeReuse({
    existingState: { ...existing, hasUnpreservedChanges: true },
    expected: { ...existing, configHash: 'def456' },
  });
  assert.equal(diverged.ok, false);
  assert.equal(diverged.action, 'BLOCKED');
  assert.ok(diverged.mismatches.includes('CONFIG_HASH_MISMATCH:abc123!=def456'));
  assert.ok(diverged.mismatches.includes('UNPRESERVED_CHANGES_PRESENT'));
});

test('Homologação ponta-a-ponta com backend mock: plan -> create -> reuse -> verify -> remove bloqueado antes de LRP', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lab-v11-mock-'));
  try {
    const stateDir = path.join(tmpDir, 'state');
    const paramsFile = path.join(tmpDir, 'parameters.json');
    fs.writeFileSync(
      paramsFile,
      JSON.stringify({
        template: 'single-repo-development',
        name: 'lab-mock-v11',
        parameters: {
          PRIMARY_REPO_SOURCE: REPO_ROOT,
          PRIMARY_BASE_REF: 'main',
          CONFIGURATION_PROFILES: ['isolated-agent', 'development'],
          COMMANDLOCAL_PROFILES: ['core', 'antigravity', 'execution-investigation'],
          VALIDATION_PROFILE: 'execution-investigation',
        },
        resourceOverrides: { cpus: 4, memory: '6g' },
      }),
    );

    const backend = createMockSbxBackend();
    const cliFlags = { stateDir };

    const planned = planLab({ target: REPO_ROOT, paramsFile, cliFlags });
    assert.equal(planned.ok, true);
    assert.equal(planned.commandLocalsSummary.commandsCount, 3);
    assert.ok(planned.lcpSummary);

    const created = createLab({ target: REPO_ROOT, paramsFile, cliFlags, backend });
    assert.equal(created.ok, true);
    assert.equal(created.reused, false);
    assert.equal(created.commandLocalsInstalled, 3);

    const reused = createLab({ target: REPO_ROOT, paramsFile, cliFlags, backend });
    assert.equal(reused.ok, true);
    assert.equal(reused.reused, true);

    const verified = verifyLab({
      name: 'lab-mock-v11',
      target: REPO_ROOT,
      template: 'single-repo-development',
      validationProfile: 'execution-investigation',
      backend,
    });
    assert.equal(verified.ok, true);
    assert.equal(verified.validationResults.length, 4);

    const blockedRm = removeLab({
      name: 'lab-mock-v11',
      target: REPO_ROOT,
      template: 'single-repo-development',
      cliFlags,
      backend,
    });
    assert.equal(blockedRm.ok, false);
    assert.ok(blockedRm.errors.includes('RESULT_EXPORT_REQUIRED_BEFORE_REMOVAL'));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
