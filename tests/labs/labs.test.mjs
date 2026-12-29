/**
 * @fileoverview Testes da infraestrutura de laboratórios configuráveis (`tools/labs/` e integração Docker Desktop).
 */

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  buildAllowedHostInvocation,
  invokeExtensionAction,
} from '../../integrations/docker-desktop-extension/host-bridge.mjs';
import {
  buildEffectiveManifest,
  collectLabObservability,
  createLab,
  executeDirectTransfer,
  executeGitProvisioning,
  getAgentAdapter,
  listLabTemplates,
  loadLabTemplate,
  openLab,
  persistMinimalLabState,
  planGitProvisioning,
  planLab,
  prepareLabContextPack,
  prepareSelectiveTransfer,
  readMinimalLabStates,
  removeLab,
  resolveLabPaths,
  validateLabTemplate,
  verifyLab,
} from '../../tools/labs/index.mjs';
import { createMockSbxBackend } from '../../tools/sandbox/index.mjs';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

test('listLabTemplates and loadLabTemplate validate multi-project-merge template cleanly', () => {
  const listRes = listLabTemplates({ target: REPO_ROOT });
  assert.equal(listRes.ok, true);
  const multi = listRes.templates.find((t) => t.id === 'multi-project-merge');
  assert.ok(multi);
  const loaded = loadLabTemplate(multi.path);
  assert.equal(loaded.ok, true);
  assert.equal(loaded.template.repositories.length, 3);
  assert.equal(loaded.template.merges.length, 1);
});

test('validateLabTemplate rejects forbidden mounts, writableEnvFiles, personal paths, and shell metacharacters', () => {
  const bad = validateLabTemplate({
    schemaVersion: '1.0',
    id: 'bad-lab',
    name: 'Bad Lab',
    backend: { type: 'sbx' },
    agent: { type: 'antigravity', inheritHostGlobals: true },
    repositories: [{ id: 'r1', role: 'primary', source: '/Users/someone/repo', destSubdir: '../escape' }],
    transferPolicy: { mode: 'selective-allowlist', allowlist: ['$HOME/.ssh/id_ed25519'], writableEnvFiles: true, excludeSecrets: false },
    validationCommands: [{ id: 'c1', argv: ['sh', '-c', 'echo hi; rm -rf /'] }],
    persistencePolicy: { ephemeral: true },
  });
  assert.equal(bad.ok, false);
  assert.ok(bad.errors.includes('INHERIT_HOST_GLOBALS_FORBIDDEN'));
  assert.ok(bad.errors.includes('WRITABLE_ENV_FILES_FORBIDDEN'));
  assert.ok(bad.errors.includes('EXCLUDE_SECRETS_REQUIRED'));
  assert.ok(bad.errors.includes('FORBIDDEN_HOST_MOUNT_REFERENCE'));
  assert.ok(bad.errors.some((e) => e.startsWith('UNSAFE_VALIDATION_ARG')));
});

test('resolveLabPaths follows CLI -> env -> privateConfig -> XDG precedence and keeps effective manifest in-memory only', () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'ie-lab-cfg-'));
  try {
    const privPath = path.join(base, 'private.json');
    fs.writeFileSync(privPath, JSON.stringify({ contextDir: path.join(base, 'priv-ctx'), agyBin: path.join(base, 'priv-agy') }));

    const resolved = resolveLabPaths({
      cliFlags: { contextDir: path.join(base, 'cli-ctx') },
      env: { DEV_BASE_AGY_BIN: path.join(base, 'env-agy'), XDG_STATE_HOME: path.join(base, 'xdg-state') },
      privateConfigPath: privPath,
      homeDir: path.join(base, 'fake-home'),
    });

    assert.equal(resolved.contextDir, path.join(base, 'cli-ctx'));
    assert.equal(resolved.agyBin, path.join(base, 'env-agy'));
    assert.equal(resolved.stateDir, path.join(base, 'xdg-state', 'dev-base', 'labs'));

    const loaded = loadLabTemplate(path.join(REPO_ROOT, 'tools/labs/templates/multi-project-merge/multi-project-merge.lab.json'));
    const manifest = buildEffectiveManifest({
      publicTemplate: loaded.template,
      privateParams: {
        PRIMARY_REPO_SOURCE: 'https://example.invalid/primary.git',
        CONSUMER_ALPHA_SOURCE: 'https://example.invalid/alpha.git',
        CONSUMER_BETA_SOURCE: 'https://example.invalid/beta.git',
        EXPERIMENTAL_MERGE_REF: 'feature/experimental',
      },
      resolvedPaths: resolved,
      labName: 'poc-lab',
    });
    assert.equal(manifest.inMemoryOnly, true);
    assert.equal(manifest.unresolvedPlaceholders.length, 0);

    const stateFile = persistMinimalLabState(resolved.stateDir, 'poc-lab', {
      templateId: 'multi-project-merge',
      status: 'PLANNED',
    });
    const savedRaw = fs.readFileSync(stateFile, 'utf8');
    assert.ok(!savedRaw.includes('https://example.invalid'));
    assert.equal(readMinimalLabStates(resolved.stateDir).length, 1);
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('prepareSelectiveTransfer enforces allowlist, blocks symlink escapes and secrets, and transfers in memory', () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'ie-lab-xfer-'));
  try {
    const srcRoot = path.join(base, 'src');
    const outside = path.join(base, 'outside.txt');
    fs.mkdirSync(srcRoot, { recursive: true });
    fs.writeFileSync(outside, 'SECRET_OUTSIDE');
    fs.writeFileSync(path.join(srcRoot, 'safe.json'), '{"token":"ghp_abcdefghijklmnopqrstuvwxyz1234567890","path":"/host/ref"}');
    fs.writeFileSync(path.join(srcRoot, '.env'), 'API_KEY=123');
    fs.symlinkSync(outside, path.join(srcRoot, 'escape-link.txt'));

    const prep = prepareSelectiveTransfer({
      sourceRoot: srcRoot,
      allowlist: [
        { sourceRel: 'safe.json', destRel: 'cfg/safe.json' },
        { sourceRel: '.env', destRel: 'cfg/.env' },
        { sourceRel: 'escape-link.txt', destRel: 'cfg/escape.txt' },
      ],
      rewriteRules: [{ from: '/host/ref', to: '/workspace/ref' }],
    });
    assert.equal(prep.items.length, 1);
    assert.ok(!prep.items[0].content.includes('ghp_abcdefghijklmnopqrstuvwxyz'));
    assert.ok(prep.items[0].content.includes('/workspace/ref'));
    assert.equal(prep.blocked.length, 2);

    const mock = createMockSbxBackend();
    mock.create({ name: 'lab-xfer', agent: 'shell' });
    const execRes = executeDirectTransfer(mock, 'lab-xfer', prep.items);
    assert.equal(execRes.ok, true);
    assert.equal(execRes.transferredCount, 1);
    assert.ok(mock.files.has('lab-xfer:/workspace/.lab-transferred/cfg/safe.json'));
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('agent adapters isolate antigravity from host globals and build project open commands', () => {
  const agy = getAgentAdapter('antigravity');
  assert.ok(agy.forbiddenInheritance.includes('credentials'));
  assert.ok(agy.forbiddenInheritance.includes('mcpConfig'));
  const cmd = agy.buildOpenInProjectCmd({
    projectSubdir: 'consumer-alpha',
    sandboxWorkspace: '/workspace/repos',
    contextAddDir: '/workspace/.lab-context',
  });
  assert.deepEqual(cmd, ['agy', '--add-dir', '/workspace/.lab-context', '/workspace/repos/consumer-alpha']);
  assert.equal(getAgentAdapter('shell').diagnoseAuth().required, false);
});

test('Git provisioner handles multi-repo clone/merge, conflict abort, and timeout cleanly via mock backend', () => {
  const plan = planGitProvisioning({
    repositories: [
      { id: 'primary', role: 'primary', source: 'https://example.invalid/p.git', ref: 'main', destSubdir: 'primary' },
      { id: 'c1', role: 'consumer', source: 'https://example.invalid/c1.git', ref: 'main', destSubdir: 'c1' },
    ],
    merges: [{ targetRepoId: 'primary', sourceRef: 'feat/exp', strategy: 'experimental' }],
  });
  assert.equal(plan.pushForbidden, true);
  assert.equal(plan.steps.length, 5);

  const mockOk = createMockSbxBackend();
  assert.equal(executeGitProvisioning(mockOk, 'lab-git', plan).ok, true);

  const mockConflict = createMockSbxBackend({
    execHandler: (_id, argv) => {
      if (argv[0] === 'git' && argv[1] === 'merge' && argv[2] !== '--abort') {
        return { ok: false, exitCode: 1, stdout: 'CONFLICT (content): Merge conflict in index.mjs', stderr: '' };
      }
      return { ok: true, exitCode: 0, stdout: '', stderr: '' };
    },
  });
  const resConflict = executeGitProvisioning(mockConflict, 'lab-git', plan);
  assert.equal(resConflict.ok, false);
  assert.equal(resConflict.status, 'CONFLICT');
  assert.equal(resConflict.conflicts[0].aborted, true);

  const mockTimeout = createMockSbxBackend({
    execHandler: () => ({ ok: false, exitCode: null, timedOut: true, stdout: '', stderr: '' }),
  });
  assert.equal(executeGitProvisioning(mockTimeout, 'lab-git', plan).status, 'TIMEOUT');
});

test('createLab, verifyLab, openLab, collectLabObservability, and removeLab work end-to-end on mock backend without touching project AGENTS.md', () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'ie-lab-e2e-'));
  try {
    const ctxDir = path.join(base, 'ctx');
    fs.mkdirSync(ctxDir, { recursive: true });
    fs.writeFileSync(path.join(ctxDir, 'laboratory.json'), '{"name":"lab"}');
    fs.writeFileSync(path.join(ctxDir, 'LAB.md'), '# Lab Guide');
    fs.writeFileSync(path.join(ctxDir, 'AGENTS.md'), '# Lab Agents');

    const mock = createMockSbxBackend();
    const opts = {
      target: REPO_ROOT,
      template: 'multi-project-merge',
      name: 'sim-lab-01',
      backend: mock,
      cliFlags: { contextDir: ctxDir, stateDir: path.join(base, 'state') },
      privateParams: {
        PRIMARY_REPO_SOURCE: 'https://example.invalid/primary.git',
        CONSUMER_ALPHA_SOURCE: 'https://example.invalid/alpha.git',
        CONSUMER_BETA_SOURCE: 'https://example.invalid/beta.git',
        EXPERIMENTAL_MERGE_REF: 'feat/test',
      },
    };

    const pRes = planLab(opts);
    assert.equal(pRes.ok, true);
    assert.equal(pRes.dryRun, true);

    const cRes = createLab(opts);
    assert.equal(cRes.ok, true);
    assert.ok(mock.files.has('sim-lab-01:/workspace/repos/consumer-alpha/.lab-context-pointer.md'));
    assert.equal(mock.files.has('sim-lab-01:/workspace/repos/consumer-alpha/AGENTS.md'), false);
    assert.ok(
      mock.calls.some(
        (c) =>
          c.op === 'exec' &&
          Array.isArray(c.argv) &&
          c.argv.some((arg) => String(arg).includes('/workspace/repos/consumer-alpha') && String(arg).includes('info/exclude') && String(arg).includes('.lab-context-pointer.md')),
      ),
    );

    assert.equal(verifyLab({ name: 'sim-lab-01', target: REPO_ROOT, template: 'multi-project-merge', backend: mock }).ok, true);

    const openPreview = openLab({ name: 'sim-lab-01', project: 'consumer-alpha', dryRun: true });
    assert.equal(openPreview.ok, true);
    assert.equal(openPreview.launcherInstalled, false);

    const obs = collectLabObservability({ backend: mock, stateDir: path.join(base, 'state'), labId: 'sim-lab-01' });
    assert.equal(obs.sourcesSeparated, true);
    assert.equal(obs.executionHistoryRef.telemetryMixedWithTranscripts, false);

    assert.equal(removeLab({ name: 'sim-lab-01', backend: mock }).ok, true);

    const pack = prepareLabContextPack({ sourceDir: ctxDir, openableProjects: ['consumer-alpha'] });
    assert.equal(pack.projectPointers[0].preservesProjectAgentsMd, true);
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('Docker Desktop extension host-bridge enforces allowlist, confirmation on destructive ops, and safe args', () => {
  assert.equal(buildAllowedHostInvocation({ action: 'shell:arbitrary' }).blocked, true);
  assert.equal(buildAllowedHostInvocation({ action: 'lab:create', params: { template: 'multi-project-merge', name: 'x1' } }).blocked, true);
  assert.equal(buildAllowedHostInvocation({ action: 'lab:rm', params: { name: 'x1' } }).blocked, true);
  assert.equal(buildAllowedHostInvocation({ action: 'lab:inspect', params: { name: 'bad;rm -rf' } }).blocked, true);

  const okPlan = buildAllowedHostInvocation({
    action: 'lab:plan',
    params: { template: 'multi-project-merge', name: 'sim-lab' },
  });
  assert.equal(okPlan.ok, true);

  const invoked = invokeExtensionAction(
    { action: 'lab:list' },
    { runCmd: () => ({ status: 0, stdout: JSON.stringify({ ok: true, sandboxes: [] }), stderr: '' }) },
  );
  assert.equal(invoked.ok, true);
  assert.deepEqual(invoked.data.sandboxes, []);
});

test('dev-base.mjs lab templates and lab doctor run cleanly without creating real sandboxes', () => {
  const tplRes = spawnSync(process.execPath, ['bin/dev-base.mjs', 'lab', 'templates', '--target', REPO_ROOT], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
  });
  assert.equal(tplRes.status, 0);
  assert.equal(JSON.parse(tplRes.stdout).ok, true);

  const createNoConfirm = spawnSync(
    process.execPath,
    ['bin/dev-base.mjs', 'lab', 'create', '--template', 'multi-project-merge', '--name', 'blocked-no-confirm'],
    { cwd: REPO_ROOT, encoding: 'utf8' },
  );
  assert.equal(createNoConfirm.status, 2);
});

test('planGitProvisioning with bundlePath cleans bundle and sanitizes origin remote', () => {
  const withRemote = planGitProvisioning({
    repositories: [
      {
        id: 'primary',
        role: 'primary',
        source: '/host/private/repo',
        bundlePath: '/tmp/lab-repo-primary.bundle',
        remoteUrl: 'git@github.com:org/repo.git',
        ref: 'main',
        destSubdir: 'primary',
      },
    ],
  });
  assert.equal(withRemote.steps[0].argv[4], '/tmp/lab-repo-primary.bundle');
  assert.deepEqual(withRemote.steps[1].argv, ['rm', '-f', '/tmp/lab-repo-primary.bundle']);
  assert.deepEqual(withRemote.steps[2].argv, ['git', '-C', '/workspace/repos/primary', 'remote', 'set-url', 'origin', 'git@github.com:org/repo.git']);

  const offline = planGitProvisioning({
    repositories: [
      {
        id: 'primary',
        role: 'primary',
        source: '/host/private/repo',
        bundlePath: '/tmp/lab-repo-primary.bundle',
        ref: 'main',
        destSubdir: 'primary',
      },
    ],
  });
  assert.deepEqual(offline.steps[2].argv, ['git', '-C', '/workspace/repos/primary', 'remote', 'remove', 'origin']);
});

test('createLab enforces zero host-repo mount by default (allowHostRepoMount=false)', () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'ie-lab-nomount-'));
  try {
    const fakeRepo = path.join(base, 'local-repo');
    fs.mkdirSync(fakeRepo, { recursive: true });
    spawnSync('git', ['init', '-b', 'main'], { cwd: fakeRepo, encoding: 'utf8' });
    spawnSync('git', ['config', 'user.email', 'test@example.invalid'], { cwd: fakeRepo, encoding: 'utf8' });
    spawnSync('git', ['config', 'user.name', 'Test'], { cwd: fakeRepo, encoding: 'utf8' });
    fs.writeFileSync(path.join(fakeRepo, 'README.md'), '# test\n');
    spawnSync('git', ['add', '.'], { cwd: fakeRepo, encoding: 'utf8' });
    spawnSync('git', ['commit', '-m', 'init'], { cwd: fakeRepo, encoding: 'utf8' });

    const mock = createMockSbxBackend();
    const res = createLab({
      target: REPO_ROOT,
      template: 'single-repo-development',
      name: 'isolated-lab',
      privateParams: {
        PRIMARY_REPO_SOURCE: fakeRepo,
        PRIMARY_BASE_REF: 'main',
        CONFIGURATION_PROFILES: [],
        COMMANDLOCAL_PROFILES: [],
        VALIDATION_PROFILE: 'execution-investigation',
      },
      backend: mock,
      cliFlags: {
        stateDir: path.join(base, 'state'),
        labStateRoot: path.join(base, 'labs'),
      },
    });
    assert.equal(res.ok, true, JSON.stringify(res));
    const createCall = mock.calls.find((c) => c.op === 'create');
    assert.ok(createCall);
    assert.deepEqual(createCall.spec.readOnlyWorkspaces, []);
    assert.ok(mock.calls.some((c) => c.op === 'copyFileToSandbox' && c.destPath === '/tmp/lab-repo-primary-core.bundle'));
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});
