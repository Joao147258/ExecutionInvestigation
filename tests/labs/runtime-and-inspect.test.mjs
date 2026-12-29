/**
 * @fileoverview Testes para bootstrap declarativo de runtime (`W1-D4`) e inspeção unilateral Host->SBX (`W1-D5`).
 */

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  createLab,
  detectProjectRuntimes,
  executeRuntimeBootstrap,
  inspectLab,
  inspectSandboxContext,
  planLab,
  planRuntimeBootstrap,
  validateRuntimeContract,
} from '../../tools/labs/index.mjs';
import { createMockSbxBackend } from '../../tools/sandbox/index.mjs';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

test('W1-D4: detectProjectRuntimes, planRuntimeBootstrap, and idempotent executeRuntimeBootstrap without apt-get', () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'ie-rt-boot-'));
  try {
    fs.writeFileSync(path.join(base, 'package.json'), '{"name":"demo","engines":{"node":">=24.0.0"}}\n');
    fs.writeFileSync(path.join(base, 'pyproject.toml'), '[project]\nname = "demo"\n');
    fs.writeFileSync(path.join(base, 'Dockerfile.sandbox'), 'FROM alpine:3.20\n');

    const detected = detectProjectRuntimes({ repoDir: base });
    assert.equal(detected.ok, true);
    assert.equal(detected.dockerfileTemplate, 'Dockerfile.sandbox');
    assert.ok(detected.detectedRuntimes.some((r) => r.name === 'node'));
    assert.ok(detected.detectedRuntimes.some((r) => r.name === 'python3'));

    const plan = planRuntimeBootstrap({
      repoDir: base,
      autoDetect: true,
      runtimeSpec: {
        enabled: true,
        proxySafe: true,
        tools: [{ name: 'go', version: '1.23.4' }],
      },
    });
    assert.equal(plan.ok, true);
    assert.equal(plan.dryRun, true);
    assert.equal(plan.proxySafe, true);
    assert.equal(plan.noDebianApt, true);
    assert.ok(plan.steps.some((s) => s.tool === 'node'));
    assert.ok(plan.steps.some((s) => s.tool === 'python3'));
    assert.ok(plan.steps.some((s) => s.tool === 'go'));
    assert.equal(plan.steps.every((s) => s.idempotent === true && s.usesApt === false), true);

    // Dry-run preserva sem chamar backend
    const dryRes = executeRuntimeBootstrap(null, 'lab-demo', plan, { dryRun: true });
    assert.equal(dryRes.ok, true);
    assert.equal(dryRes.dryRun, true);

    // Execução idempotente: node já presente, python3 e go instalados
    const mockBackend = createMockSbxBackend({
      sandboxes: [{ name: 'lab-demo', status: 'running' }],
      execHandler: (_name, argv) => {
        const cmd = argv.join(' ');
        if (cmd.includes('command -v node')) {
          return { ok: true, exitCode: 0, stdout: '/usr/local/bin/node\n', stderr: '' };
        }
        if (cmd.includes('command -v')) {
          return { ok: false, exitCode: 1, stdout: '', stderr: '' };
        }
        return { ok: true, exitCode: 0, stdout: 'installed\n', stderr: '' };
      },
    });
    const execRes = executeRuntimeBootstrap(mockBackend, 'lab-demo', plan, { dryRun: false });
    assert.equal(execRes.ok, true);
    assert.deepEqual(execRes.alreadyPresent, ['node']);
    assert.deepEqual(execRes.installed, ['python3', 'go']);
    assert.deepEqual(execRes.failed, []);

    // Cenários negativos: rejeitar apt-get / deb.debian.org / path traversal / caminho pessoal
    const badApt = validateRuntimeContract({
      proxySafe: true,
      tools: [{ name: 'node', installCommand: 'apt-get update && apt-get install -y nodejs' }],
    });
    assert.equal(badApt.ok, false);
    assert.ok(badApt.errors.includes('FORBIDDEN_APT_IN_TOOL_COMMAND:node'));

    const badPath = validateRuntimeContract({ dockerfileTemplate: '../../etc/passwd' });
    assert.equal(badPath.ok, false);
    assert.ok(badPath.errors.includes('UNSAFE_DOCKERFILE_TEMPLATE_PATH'));
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('W1-D4: dev-base lab runtime-bootstrap --plan executes cleanly on ExecutionInvestigation', () => {
  const cliRes = spawnSync(
    process.execPath,
    ['bin/dev-base.mjs', 'lab', 'runtime-bootstrap', '--repo-dir', REPO_ROOT, '--auto-detect', '--plan'],
    { cwd: REPO_ROOT, encoding: 'utf8' },
  );
  assert.equal(cliRes.status, 0, cliRes.stderr);
  const parsed = JSON.parse(cliRes.stdout);
  assert.equal(parsed.ok, true);
  assert.equal(parsed.dryRun, true);
  assert.equal(parsed.noDebianApt, true);
  assert.ok(parsed.steps.some((s) => s.tool === 'node'));
  const nodeStep = parsed.steps.find((s) => s.tool === 'node');
  assert.ok(nodeStep.installCommand.includes(".tar.gz"));
  assert.ok(nodeStep.installCommand.includes("SHASUMS256.txt"));
  assert.ok(nodeStep.installCommand.includes("uname -m"));
  assert.equal(nodeStep.installCommand.includes("tar -xJ"), false);
});

test('W1-D5: inspectSandboxContext and inspectLab capture repos, runtime health, latest session, and write sanitized report', () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'ie-sbx-inspect-'));
  try {
    const reportRoot = path.join(base, 'Dev_Labs', 'lab-demo', 'reports');
    const mockStdout = [
      '__SEC_REPOS__',
      'REPO\tprimary-core\tmain\tabc1234\t1\tabc1234 feat: update|def5678 init',
      '__SEC_RUNTIMES__',
      'RT\tnode\t1\tv24.18.0',
      'RT\tgit\t1\tgit version 2.43.0',
      'RT\tgo\t0\tmissing',
      'PATH_SBX\t/opt/sandbox-user/.local/bin:/workspace/.sandbox-bin:/usr/bin',
      '__SEC_AGENT__',
      'SESSION_DIR\t/workspace/records/execution-history\t2026-12-27-session.json',
      'SESSION_DIR\t/home/agent/.gemini/antigravity-cli/brain\tconv-123',
      'AGENT_HIST\t{"display":"status"}',
      'AGENT_LOG\t/tmp/agent-main.log\t42',
    ].join('\n');

    const mockBackend = createMockSbxBackend({
      sandboxes: [{ name: 'lab-demo', status: 'running' }],
      execHandler: () => ({ ok: true, exitCode: 0, stdout: mockStdout, stderr: '' }),
    });

    const ctx = inspectSandboxContext({
      labId: 'lab-demo',
      backend: mockBackend,
      reportRoot,
      writeReport: true,
    });
    assert.equal(ctx.ok, true);
    assert.equal(ctx.readOnly, true);
    assert.equal(ctx.isolatedFromHostRepo, true);
    assert.equal(ctx.repos.length, 1);
    assert.equal(ctx.repos[0].repo, 'primary-core');
    assert.equal(ctx.repos[0].dirty, true);
    assert.equal(ctx.runtimeHealth.runtimes.node.present, true);
    assert.equal(ctx.runtimeHealth.runtimes.go.present, false);
    assert.equal(ctx.runtimeHealth.hasSandboxBinInPath, true);
    assert.equal(ctx.latestAgentSession.hasRecordedSession, true);
    assert.ok(ctx.latestAgentSession.recentHistory.length >= 1);
    assert.ok(ctx.writtenReports?.json && fs.existsSync(ctx.writtenReports.json));
    assert.ok(ctx.writtenReports?.markdown && fs.existsSync(ctx.writtenReports.markdown));
    assert.ok(fs.readFileSync(ctx.writtenReports.markdown, 'utf8').includes('# Inspeção Unilateral Host -> SBX'));

    // Integração com inspectLab preservando campos existentes
    const labInsp = inspectLab({
      name: 'lab-demo',
      backend: mockBackend,
      includeContext: true,
      writeReport: false,
    });
    assert.equal(labInsp.ok, true);
    assert.equal(labInsp.labId, 'lab-demo');
    assert.ok(labInsp.detail);
    assert.ok(labInsp.sandboxContext);
    assert.equal(labInsp.sandboxContext.repos[0].repo, 'primary-core');

    // Cenário negativo: backend indisponível
    const badCtx = inspectSandboxContext({ labId: 'lab-demo', backend: null });
    assert.equal(badCtx.ok, false);
    assert.equal(badCtx.status, 'BLOCKED');
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('W1-D4: planLab and createLab integrate runtimeBootstrap when template enables runtime', () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'ie-lab-rt-'));
  try {
    const tplPath = path.join(base, 'rt.lab.json');
    fs.writeFileSync(tplPath, JSON.stringify({
      schemaVersion: '1.1',
      id: 'rt-lab',
      name: 'Runtime Lab',
      backend: { type: 'mock' },
      agent: { type: 'shell', inheritHostGlobals: false },
      repositories: [{ id: 'primary', role: 'primary', source: '${PRIMARY_REPO_SOURCE}', destSubdir: 'primary-core' }],
      runtime: { enabled: true, autoDetect: true, proxySafe: true },
      persistencePolicy: { ephemeral: false },
    }));

    const pRes = planLab({
      target: REPO_ROOT,
      template: tplPath,
      name: 'rt-lab-test',
      privateParams: { PRIMARY_REPO_SOURCE: REPO_ROOT },
      cliFlags: { stateDir: path.join(base, 'state') },
    });
    assert.equal(pRes.ok, true);
    assert.equal(pRes.runtimeBootstrapSummary.enabled, true);
    assert.equal(pRes.runtimeBootstrapSummary.noDebianApt, true);
    assert.ok(pRes.runtimeBootstrapSummary.stepsCount >= 1);

    const mockBackend = createMockSbxBackend({
      execHandler: () => ({ ok: true, exitCode: 0, stdout: '', stderr: '' }),
    });
    const cRes = createLab({
      target: REPO_ROOT,
      template: tplPath,
      name: 'rt-lab-test',
      privateParams: { PRIMARY_REPO_SOURCE: REPO_ROOT },
      backend: mockBackend,
      cliFlags: { stateDir: path.join(base, 'state') },
    });
    assert.equal(cRes.ok, true);
    assert.equal(cRes.runtimeBootstrap.ok, true);
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('W1-D4: dev-base lab runtime-bootstrap --runtime-spec supports shellcheck and explicit tools', () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'ie-rt-spec-'));
  try {
    const specPath = path.join(base, 'runtime.json');
    fs.writeFileSync(specPath, JSON.stringify({
      schemaVersion: '1.0',
      enabled: true,
      tools: [
        { name: 'node', version: '24.18.0' },
        { name: 'shellcheck', version: '0.10.0' },
      ],
    }));
    const cliRes = spawnSync(
      process.execPath,
      ['bin/dev-base.mjs', 'lab', 'runtime-bootstrap', '--runtime-spec', specPath, '--plan'],
      { cwd: REPO_ROOT, encoding: 'utf8' },
    );
    assert.equal(cliRes.status, 0, cliRes.stderr);
    const parsed = JSON.parse(cliRes.stdout);
    assert.equal(parsed.ok, true);
    assert.ok(parsed.steps.some((s) => s.tool === 'node' && s.version === '24.18.0'));
    assert.ok(parsed.steps.some((s) => s.tool === 'shellcheck' && s.version === '0.10.0'));
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('Regressão W1-D4: comandos gerados para o catálogo passam em sh -n e node evita tar -xJ/apt-get', () => {
  const plan = planRuntimeBootstrap({
    runtimeSpec: {
      schemaVersion: '1.0',
      enabled: true,
      tools: [
        { name: 'node', version: '24.18.0' },
        { name: 'shellcheck', version: '0.10.0' },
        { name: 'python3', version: '3.12' },
        { name: 'uv' },
        { name: 'go', version: '1.23.4' },
        { name: 'rust', version: 'stable' },
        { name: 'pnpm' },
      ],
    },
  });
  assert.equal(plan.ok, true);
  assert.equal(plan.steps.length, 7);

  for (const step of plan.steps) {
    const syntax = spawnSync('sh', ['-n', '-c', step.installCommand], { encoding: 'utf8' });
    assert.equal(syntax.status, 0, `Falha de sintaxe shell em ${step.tool}: ${syntax.stderr}`);
    assert.equal(/\b(apt-get|deb\.debian\.org)\b/.test(step.installCommand), false);
  }

  const nodeStep = plan.steps.find((s) => s.tool === 'node');
  assert.ok(nodeStep.installCommand.includes('.tar.gz'));
  assert.ok(nodeStep.installCommand.includes('tar -xz'));
  assert.ok(nodeStep.installCommand.includes('SHASUMS256.txt'));
  assert.ok(nodeStep.installCommand.includes('uname -m'));
  assert.equal(nodeStep.installCommand.includes('tar -xJ'), false);
});

test('Regressão W1-D4: CLI --template lê runtime do .lab.json e validateRuntimeContract bloqueia caminhos pessoais', () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'ie-rt-tpl-'));
  try {
    const tplPath = path.join(base, 'sample.lab.json');
    fs.writeFileSync(tplPath, JSON.stringify({
      schemaVersion: '1.1',
      id: 'sample-lab',
      name: 'Sample Lab',
      backend: { type: 'mock' },
      agent: { type: 'shell', inheritHostGlobals: false },
      repositories: [{ id: 'primary', role: 'primary', source: '${PRIMARY_REPO_SOURCE}', destSubdir: 'primary-core' }],
      runtime: {
        enabled: true,
        autoDetect: false,
        tools: [
          { name: 'node', version: '24.18.0' },
          { name: 'shellcheck', version: '0.10.0' },
        ],
      },
      persistencePolicy: { ephemeral: false },
    }));

    const cliRes = spawnSync(
      process.execPath,
      ['bin/dev-base.mjs', 'lab', 'runtime-bootstrap', '--template', tplPath, '--plan'],
      { cwd: REPO_ROOT, encoding: 'utf8' },
    );
    assert.equal(cliRes.status, 0, cliRes.stderr);
    const parsed = JSON.parse(cliRes.stdout);
    assert.equal(parsed.ok, true);
    assert.ok(parsed.steps.some((s) => s.tool === 'node' && s.version === '24.18.0'));
    assert.ok(parsed.steps.some((s) => s.tool === 'shellcheck' && s.version === '0.10.0'));

    const invalid = validateRuntimeContract({
      schemaVersion: '1.0',
      enabled: true,
      dockerfileTemplate: '/home/alice/Dockerfile',
      tools: [{ name: 'node', version: '24.18.0' }],
    });
    assert.equal(invalid.ok, false);
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('Regressão W1-D5: INSPECT_SCRIPT real detecta .gemini/antigravity-cli, sanitiza segredos e não usa typo antigo', () => {
  const inspectorSrc = fs.readFileSync(path.join(REPO_ROOT, 'tools/labs/sandbox-inspector.mjs'), 'utf8');
  assert.equal(inspectorSrc.includes('/.gemini/antigravity/'), false);

  const tempHome = fs.mkdtempSync(path.join(os.tmpdir(), 'ie-insp-home-'));
  try {
    const brainDir = path.join(tempHome, '.gemini', 'antigravity-cli', 'brain', 'conv-reg-001');
    fs.mkdirSync(brainDir, { recursive: true });
    const syntheticToken = 'ghp_' + 'a'.repeat(36);
    fs.writeFileSync(
      path.join(tempHome, '.gemini', 'antigravity-cli', 'history.jsonl'),
      `${JSON.stringify({ display: `check ${syntheticToken}`, conversationId: 'conv-reg-001' })}\n`,
    );

    const realShBackend = {
      exec(_labId, argv) {
        const res = spawnSync(argv[0], argv.slice(1), {
          encoding: 'utf8',
          env: { ...process.env, HOME: tempHome },
        });
        return {
          ok: res.status === 0,
          exitCode: res.status ?? 1,
          stdout: res.stdout || '',
          stderr: res.stderr || '',
        };
      },
    };

    const res = inspectSandboxContext({ labId: 'reg-lab', backend: realShBackend });
    assert.equal(res.ok, true);
    assert.equal(res.latestAgentSession.hasRecordedSession, true);
    assert.ok(res.latestAgentSession.sessionDirs.some((d) => d.latestEntry === 'conv-reg-001'));
    assert.ok(res.latestAgentSession.recentHistory.length >= 1);
    assert.equal(JSON.stringify(res).includes(syntheticToken), false);
  } finally {
    fs.rmSync(tempHome, { recursive: true, force: true });
  }
});

test('Regressão W1-D1/W1-D2: diretórios legados removidos da raiz e referências atualizadas', () => {
  assert.equal(fs.existsSync(path.join(REPO_ROOT, 'sandbox')), false);
  assert.equal(fs.existsSync(path.join(REPO_ROOT, 'lab')), false);
  assert.equal(fs.existsSync(path.join(REPO_ROOT, 'templates', 'labs')), false);

  const ps1 = fs.readFileSync(path.join(REPO_ROOT, 'tools/sandbox/provisioning/sbx-bootstrap.ps1'), 'utf8');
  assert.equal(ps1.includes('./sandbox/scripts/'), false);

  const readme = fs.readFileSync(path.join(REPO_ROOT, 'tools/sandbox/examples/docker-sandbox/README.md'), 'utf8');
  assert.equal(readme.includes('lab/docker-sandbox/'), false);
});
