/**
 * @fileoverview Testes automatizados do launcher e dispatcher `ambiente` (`tests/launcher/launcher.test.mjs`).
 */

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const LAUNCHER_BIN = path.join(REPO_ROOT, 'bin', 'ambiente-launcher.mjs');

function makeStubExecutable(filePath, scriptBody) {
  fs.writeFileSync(filePath, `#!/usr/bin/env node\n${scriptBody}`, { mode: 0o755 });
}

function setupFixture() {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'amb-launcher-test-'));
  const callerDir = path.join(base, 'caller with spaces');
  const invRoot = path.join(base, 'InvestigationExecute');
  const extraDirA = path.join(base, 'dir with spaces');
  const extraDirB = path.join(base, 'dir-b');
  const symlinkDup = path.join(base, 'symlink-to-a');
  const missingDir = path.join(base, 'optional-missing');
  const agyStub = path.join(base, 'stub-agy.mjs');
  const agyLog = path.join(base, 'agy-invocation.json');
  const privateCli = path.join(base, 'private-cli.mjs');
  const instructionFile = path.join(base, 'session-instruction.md');
  const configFile = path.join(base, 'launcher.json');

  fs.mkdirSync(callerDir, { recursive: true });
  fs.mkdirSync(path.join(invRoot, 'bin'), { recursive: true });
  fs.mkdirSync(extraDirA, { recursive: true });
  fs.mkdirSync(extraDirB, { recursive: true });
  fs.symlinkSync(extraDirA, symlinkDup);

  makeStubExecutable(
    agyStub,
    `
import fs from 'node:fs';
const logPath = process.env.STUB_LOG_PATH;
fs.writeFileSync(logPath, JSON.stringify({
  cwd: process.cwd(),
  argv: process.argv.slice(2),
  env: {
    AMBIENTE_SESSION: process.env.AMBIENTE_SESSION || null,
    EH_SESSION_SCOPE: process.env.EH_SESSION_SCOPE || null,
    EH_MIRROR_DIR: process.env.EH_MIRROR_DIR || null,
    EH_ALLOWED_ADDITIONAL_WORKSPACES: process.env.EH_ALLOWED_ADDITIONAL_WORKSPACES || null,
    AMBIENTE_ALLOWED_WORKSPACES: process.env.AMBIENTE_ALLOWED_WORKSPACES || null,
  },
}));
const code = Number(process.env.STUB_EXIT_CODE || '0');
process.exit(code);
`,
  );

  makeStubExecutable(
    path.join(invRoot, 'bin', 'dev-base.mjs'),
    `
process.stdout.write(JSON.stringify({ target: 'dev-base', argv: process.argv.slice(2) }));
process.exit(Number(process.env.STUB_EXIT_CODE || '0'));
`,
  );

  makeStubExecutable(
    path.join(invRoot, 'bin', 'eh-inspect.mjs'),
    `
process.stdout.write(JSON.stringify({ target: 'eh-inspect', argv: process.argv.slice(2) }));
process.exit(Number(process.env.STUB_EXIT_CODE || '0'));
`,
  );

  makeStubExecutable(
    privateCli,
    `
process.stdout.write(JSON.stringify({ target: 'private-cli', argv: process.argv.slice(2) }));
process.exit(Number(process.env.STUB_EXIT_CODE || '0'));
`,
  );

  fs.writeFileSync(instructionFile, '  Priorize InvestigationExecute e leia apenas o necessario.  \n', 'utf8');

  fs.writeFileSync(
    configFile,
    JSON.stringify(
      {
        schemaVersion: '1.0',
        investigationExecuteRoot: invRoot,
        privateCliPath: privateCli,
        agyBinary: agyStub,
        instructionFile,
        addDirs: [invRoot, extraDirA, symlinkDup, extraDirB, extraDirA, missingDir],
        referenceFiles: [path.join(base, 'GEMINI.md')],
      },
      null,
      2,
    ),
    'utf8',
  );

  return {
    base,
    callerDir,
    invRoot,
    extraDirA,
    extraDirB,
    missingDir,
    agyStub,
    agyLog,
    privateCli,
    instructionFile,
    configFile,
  };
}

test('session launch sets cwd, deduplicates --add-dir, handles spaces, warns on missing optional dirs, and preserves exit code', () => {
  const fx = setupFixture();
  try {
    const res = spawnSync(process.execPath, [LAUNCHER_BIN, '--config', fx.configFile], {
      cwd: fx.callerDir,
      encoding: 'utf8',
      env: { ...process.env, STUB_LOG_PATH: fx.agyLog, STUB_EXIT_CODE: '42' },
    });

    assert.equal(res.status, 42);
    assert.ok(res.stderr.includes(`OPTIONAL_DIR_MISSING:${fx.missingDir}`));

    const recorded = JSON.parse(fs.readFileSync(fx.agyLog, 'utf8'));
    assert.equal(recorded.cwd, fx.invRoot);
    assert.deepEqual(recorded.argv, [
      '--add-dir',
      fx.extraDirA,
      '--add-dir',
      fx.extraDirB,
      '--prompt-interactive',
      'Priorize InvestigationExecute e leia apenas o necessario.',
    ]);
    assert.deepEqual(recorded.env, {
      AMBIENTE_SESSION: '1',
      EH_SESSION_SCOPE: 'ambiente',
      EH_MIRROR_DIR: null,
      EH_ALLOWED_ADDITIONAL_WORKSPACES: null,
      AMBIENTE_ALLOWED_WORKSPACES: JSON.stringify([fx.extraDirA, fx.extraDirB]),
    });
  } finally {
    fs.rmSync(fx.base, { recursive: true, force: true });
  }
});

test('missing investigationExecuteRoot or missing agy binary fails cleanly with exit code 1', () => {
  const fx = setupFixture();
  try {
    const badRootCfg = path.join(fx.base, 'bad-root.json');
    fs.writeFileSync(
      badRootCfg,
      JSON.stringify({
        investigationExecuteRoot: path.join(fx.base, 'non-existent-root'),
        agyBinary: fx.agyStub,
      }),
    );
    const r1 = spawnSync(process.execPath, [LAUNCHER_BIN, '--config', badRootCfg], {
      cwd: fx.callerDir,
      encoding: 'utf8',
    });
    assert.equal(r1.status, 1);
    assert.ok(r1.stderr.includes('INVESTIGATION_EXECUTE_UNAVAILABLE'));

    const badBinCfg = path.join(fx.base, 'bad-bin.json');
    fs.writeFileSync(
      badBinCfg,
      JSON.stringify({
        investigationExecuteRoot: fx.invRoot,
        agyBinary: path.join(fx.base, 'missing-agy-bin'),
      }),
    );
    const r2 = spawnSync(process.execPath, [LAUNCHER_BIN, '--config', badBinCfg], {
      cwd: fx.callerDir,
      encoding: 'utf8',
    });
    assert.equal(r2.status, 1);
    assert.ok(r2.stderr.includes('AGY_BINARY_NOT_FOUND'));
  } finally {
    fs.rmSync(fx.base, { recursive: true, force: true });
  }
});

test('--dry-run outputs plan without executing stub and --no-instruction omits --prompt-interactive', () => {
  const fx = setupFixture();
  try {
    const res = spawnSync(
      process.execPath,
      [LAUNCHER_BIN, '--config', fx.configFile, '--dry-run', '--no-instruction', '--', '--model', 'fast'],
      { cwd: fx.callerDir, encoding: 'utf8', env: { ...process.env, STUB_LOG_PATH: fx.agyLog } },
    );

    assert.equal(res.status, 0, res.stderr);
    assert.equal(fs.existsSync(fx.agyLog), false);

    const plan = JSON.parse(res.stdout);
    assert.equal(plan.mode, 'session');
    assert.equal(plan.cwd, fx.invRoot);
    assert.deepEqual(plan.args, ['--add-dir', fx.extraDirA, '--add-dir', fx.extraDirB, '--model', 'fast']);
  } finally {
    fs.rmSync(fx.base, { recursive: true, force: true });
  }
});

test('dispatcher forwards exec, historico, privado, legacy subcommands, and -- args verbatim with exit codes', () => {
  const fx = setupFixture();
  try {
    const execRes = spawnSync(
      process.execPath,
      [LAUNCHER_BIN, '--config', fx.configFile, 'exec', 'projects', 'doctor', '--target', '/tmp/path with spaces'],
      { cwd: fx.callerDir, encoding: 'utf8', env: { ...process.env, STUB_EXIT_CODE: '7' } },
    );
    assert.equal(execRes.status, 7);
    assert.deepEqual(JSON.parse(execRes.stdout), {
      target: 'dev-base',
      argv: ['projects', 'doctor', '--target', '/tmp/path with spaces'],
    });

    const histRes = spawnSync(
      process.execPath,
      [LAUNCHER_BIN, '--config', fx.configFile, 'historico', '--list', '--workspace', '/tmp/ws space'],
      { cwd: fx.callerDir, encoding: 'utf8', env: { ...process.env, STUB_EXIT_CODE: '3' } },
    );
    assert.equal(histRes.status, 3);
    assert.deepEqual(JSON.parse(histRes.stdout), {
      target: 'eh-inspect',
      argv: ['--list', '--workspace', '/tmp/ws space'],
    });

    const privRes = spawnSync(
      process.execPath,
      [LAUNCHER_BIN, '--config', fx.configFile, 'privado', 'credentials', 'status'],
      { cwd: fx.callerDir, encoding: 'utf8', env: { ...process.env, STUB_EXIT_CODE: '0' } },
    );
    assert.equal(privRes.status, 0);
    assert.deepEqual(JSON.parse(privRes.stdout), {
      target: 'private-cli',
      argv: ['credentials', 'status'],
    });

    const legacyRes = spawnSync(
      process.execPath,
      [LAUNCHER_BIN, '--config', fx.configFile, 'doctor', '--json'],
      { cwd: fx.callerDir, encoding: 'utf8', env: { ...process.env, STUB_EXIT_CODE: '2' } },
    );
    assert.equal(legacyRes.status, 2);
    assert.deepEqual(JSON.parse(legacyRes.stdout), {
      target: 'private-cli',
      argv: ['doctor', '--json'],
    });

    const agyExtraRes = spawnSync(
      process.execPath,
      [LAUNCHER_BIN, '--config', fx.configFile, '--', '--agent', 'exec', '--model', 'my model'],
      { cwd: fx.callerDir, encoding: 'utf8', env: { ...process.env, STUB_LOG_PATH: fx.agyLog, STUB_EXIT_CODE: '0' } },
    );
    assert.equal(agyExtraRes.status, 0);
    const recorded = JSON.parse(fs.readFileSync(fx.agyLog, 'utf8'));
    assert.deepEqual(recorded.argv.slice(-4), ['--agent', 'exec', '--model', 'my model']);
  } finally {
    fs.rmSync(fx.base, { recursive: true, force: true });
  }
});

test('launching session does not mutate files in target directories', () => {
  const fx = setupFixture();
  try {
    const beforeA = fs.readdirSync(fx.extraDirA);
    const beforeB = fs.readdirSync(fx.extraDirB);
    const res = spawnSync(process.execPath, [LAUNCHER_BIN, '--config', fx.configFile], {
      cwd: fx.callerDir,
      encoding: 'utf8',
      env: { ...process.env, STUB_LOG_PATH: fx.agyLog },
    });
    assert.equal(res.status, 0);
    assert.deepEqual(fs.readdirSync(fx.extraDirA), beforeA);
    assert.deepEqual(fs.readdirSync(fx.extraDirB), beforeB);
  } finally {
    fs.rmSync(fx.base, { recursive: true, force: true });
  }
});

test('ambiente-on-stop hook physically separates direct project records from ambiente records and blocks unauthorized workspaces', () => {
  const fx = setupFixture();
  try {
    fs.mkdirSync(path.join(fx.invRoot, 'scripts'), { recursive: true });
    fs.copyFileSync(
      path.join(REPO_ROOT, 'scripts', 'ambiente-on-stop.mjs'),
      path.join(fx.invRoot, 'scripts', 'ambiente-on-stop.mjs'),
    );
    fs.symlinkSync(path.join(REPO_ROOT, 'tools'), path.join(fx.invRoot, 'tools'));

    const sourceRoot = path.join(fx.base, 'provider-source');
    const centralRoot = path.join(fx.base, 'central');
    const stateRoot = path.join(fx.base, 'state');
    const unauthorizedDir = path.join(fx.base, 'unauthorized-dir');
    fs.mkdirSync(sourceRoot, { recursive: true });
    fs.mkdirSync(unauthorizedDir, { recursive: true });

    const makeTranscript = (convId, promptText) => {
      const logDir = path.join(sourceRoot, 'brain', convId, '.system_generated', 'logs');
      fs.mkdirSync(logDir, { recursive: true });
      const transcriptPath = path.join(logDir, 'transcript.jsonl');
      const lines = [
        JSON.stringify({
          type: 'user',
          timestamp: '2026-12-21T13:00:00.000Z',
          message: { content: [{ type: 'text', text: promptText }] },
        }),
        JSON.stringify({
          type: 'assistant',
          timestamp: '2026-12-21T13:00:05.000Z',
          message: { content: [{ type: 'text', text: `Resposta para ${promptText}` }] },
        }),
      ];
      fs.writeFileSync(transcriptPath, `${lines.join('\n')}\n`, 'utf8');
      return transcriptPath;
    };

    const runOnStop = (payload, extraEnv = {}) => {
      const baseEnv = { ...process.env };
      delete baseEnv.EH_SESSION_SCOPE;
      delete baseEnv.EH_MIRROR_DIR;
      delete baseEnv.EH_ALLOWED_ADDITIONAL_WORKSPACES;
      delete baseEnv.AMBIENTE_SESSION;
      delete baseEnv.AMBIENTE_ALLOWED_WORKSPACES;
      return spawnSync(process.execPath, [path.join(fx.invRoot, 'scripts', 'ambiente-on-stop.mjs')], {
        cwd: fx.invRoot,
        input: JSON.stringify(payload),
        encoding: 'utf8',
        env: {
          ...baseEnv,
          EH_PROVIDER_SOURCE_ROOT: sourceRoot,
          EH_CENTRAL_DIR: path.join(centralRoot, payload.conversationId),
          EH_STATE_DIR: path.join(stateRoot, payload.conversationId),
          AMBIENTE_LAUNCHER_CONFIG: fx.configFile,
          ...extraEnv,
        },
      });
    };

    // 1. Direct project session -> records/execution-history/
    const directId = '11111111-1111-4111-8111-111111111111';
    const directTranscript = makeTranscript(directId, 'Sessao direta do projeto');
    const rDirect = runOnStop({
      conversationId: directId,
      cwd: fx.invRoot,
      workspacePaths: [fx.invRoot],
      transcriptPath: directTranscript,
    });
    assert.equal(rDirect.status, 0);
    assert.equal(fs.existsSync(path.join(fx.invRoot, 'records', 'execution-history', 'index.md')), true);
    assert.equal(fs.existsSync(path.join(fx.invRoot, 'records', 'ambiente', 'index.md')), false);

    // 2. Ambiente session via explicit env vars -> records/ambiente/
    const ambEnvId = '22222222-2222-4222-8222-222222222222';
    const ambEnvTranscript = makeTranscript(ambEnvId, 'Sessao ambiente via env');
    const rAmbEnv = runOnStop(
      {
        conversationId: ambEnvId,
        cwd: fx.invRoot,
        workspacePaths: [fx.invRoot, fx.extraDirA, fx.extraDirB],
        transcriptPath: ambEnvTranscript,
      },
      {
        EH_SESSION_SCOPE: 'ambiente',
        EH_MIRROR_DIR: path.join(fx.base, 'wrong-mirror'),
        AMBIENTE_ALLOWED_WORKSPACES: JSON.stringify([fx.extraDirA, fx.extraDirB]),
      },
    );
    assert.equal(rAmbEnv.status, 0);
    assert.equal(fs.existsSync(path.join(fx.invRoot, 'records', 'ambiente', 'index.md')), true);
    const ambIndex1 = fs.readFileSync(path.join(fx.invRoot, 'records', 'ambiente', 'index.md'), 'utf8');
    const directIndex1 = fs.readFileSync(path.join(fx.invRoot, 'records', 'execution-history', 'index.md'), 'utf8');
    assert.ok(ambIndex1.includes('22222222'));
    assert.equal(directIndex1.includes('22222222'), false);

    // 3. Ambiente session via launcher.json fallback (no EH_SESSION_SCOPE) -> records/ambiente/
    const ambFallbackId = '33333333-3333-4333-8333-333333333333';
    const ambFallbackTranscript = makeTranscript(ambFallbackId, 'Sessao ambiente via fallback');
    const rAmbFallback = runOnStop({
      conversationId: ambFallbackId,
      cwd: fx.invRoot,
      workspacePaths: [fx.invRoot, fx.extraDirA],
      transcriptPath: ambFallbackTranscript,
    });
    assert.equal(rAmbFallback.status, 0);
    const ambIndex2 = fs.readFileSync(path.join(fx.invRoot, 'records', 'ambiente', 'index.md'), 'utf8');
    const directIndex2 = fs.readFileSync(path.join(fx.invRoot, 'records', 'execution-history', 'index.md'), 'utf8');
    assert.ok(ambIndex2.includes('33333333'));
    assert.equal(directIndex2.includes('33333333'), false);

    // 4. Unauthorized extra workspace is still blocked (AMBIGUOUS)
    const badId = '44444444-4444-4444-8444-444444444444';
    const badTranscript = makeTranscript(badId, 'Sessao nao autorizada');
    const rBad = runOnStop({
      conversationId: badId,
      cwd: fx.invRoot,
      workspacePaths: [fx.invRoot, fx.extraDirA, unauthorizedDir],
      transcriptPath: badTranscript,
    });
    assert.equal(rBad.status, 0);
    const ambIndex3 = fs.readFileSync(path.join(fx.invRoot, 'records', 'ambiente', 'index.md'), 'utf8');
    const directIndex3 = fs.readFileSync(path.join(fx.invRoot, 'records', 'execution-history', 'index.md'), 'utf8');
    assert.equal(ambIndex3.includes('44444444'), false);
    assert.equal(directIndex3.includes('44444444'), false);

    // 5. Malformed AMBIENTE_ALLOWED_WORKSPACES is rejected with diagnostic and authorizes nothing
    const badJsonId = '55555555-5555-4555-8555-555555555555';
    const badJsonTranscript = makeTranscript(badJsonId, 'Sessao com lista malformada');
    const rBadJson = runOnStop(
      {
        conversationId: badJsonId,
        cwd: fx.invRoot,
        workspacePaths: [fx.invRoot, fx.extraDirA],
        transcriptPath: badJsonTranscript,
      },
      {
        EH_SESSION_SCOPE: 'ambiente',
        AMBIENTE_ALLOWED_WORKSPACES: '["/valid", 123',
      },
    );
    assert.equal(rBadJson.status, 0);
    const diagPath = path.join(stateRoot, badJsonId, 'diagnostics.jsonl');
    assert.equal(fs.existsSync(diagPath), true);
    assert.ok(fs.readFileSync(diagPath, 'utf8').includes('HOOK_STOP_INVALID_ALLOWED_WORKSPACES'));
    const ambIndex4 = fs.readFileSync(path.join(fx.invRoot, 'records', 'ambiente', 'index.md'), 'utf8');
    assert.equal(ambIndex4.includes('55555555'), false);
  } finally {
    fs.rmSync(fx.base, { recursive: true, force: true });
  }
});

test('consumer projects A and B stay isolated from inherited ambiente session env vars (new and legacy)', () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'eh-consumer-iso-'));
  try {
    const fakeHome = path.join(base, 'home');
    const fakeXdg = path.join(base, 'xdg-data');
    const sourceRoot = path.join(base, 'provider-source');
    const ambMirror = path.join(base, 'ambiente-records');
    const consumerA = path.join(base, 'consumer-a');
    const consumerB = path.join(base, 'consumer-b');
    const extraDir = path.join(base, 'extra-dir');
    fs.mkdirSync(fakeHome, { recursive: true });
    fs.mkdirSync(fakeXdg, { recursive: true });
    fs.mkdirSync(sourceRoot, { recursive: true });
    fs.mkdirSync(ambMirror, { recursive: true });
    fs.mkdirSync(extraDir, { recursive: true });

    for (const consumerRoot of [consumerA, consumerB]) {
      fs.mkdirSync(path.join(consumerRoot, 'scripts', 'history'), { recursive: true });
      fs.copyFileSync(
        path.join(REPO_ROOT, 'scripts', 'history', 'on-stop.mjs'),
        path.join(consumerRoot, 'scripts', 'history', 'on-stop.mjs'),
      );
      fs.symlinkSync(path.join(REPO_ROOT, 'tools'), path.join(consumerRoot, 'tools'));
      fs.writeFileSync(
        path.join(consumerRoot, 'execution-history.config.json'),
        JSON.stringify({
          schemaVersion: '1.0',
          provider: 'antigravity',
          projectName: path.basename(consumerRoot),
          projectIdentifier: `${path.basename(consumerRoot)}-id`,
          directoryKey: `${path.basename(consumerRoot)}-key`,
          capabilities: { localMirror: true },
          storage: { mirrorRelativeDir: 'records/execution-history' },
        }),
      );
    }

    const runConsumer = (consumerRoot, convId, extraEnv = {}) => {
      const logDir = path.join(sourceRoot, 'brain', convId, '.system_generated', 'logs');
      fs.mkdirSync(logDir, { recursive: true });
      const transcriptPath = path.join(logDir, 'transcript.jsonl');
      fs.writeFileSync(
        transcriptPath,
        [
          JSON.stringify({ type: 'user', timestamp: '2026-12-21T13:00:00Z', message: { content: [{ type: 'text', text: `Msg ${convId}` }] } }),
          JSON.stringify({ type: 'assistant', timestamp: '2026-12-21T13:00:01Z', message: { content: [{ type: 'text', text: `Resp ${convId}` }] } }),
        ].join('\n') + '\n',
      );
      return spawnSync(process.execPath, [path.join(consumerRoot, 'scripts', 'history', 'on-stop.mjs')], {
        cwd: consumerRoot,
        input: JSON.stringify({
          conversationId: convId,
          cwd: consumerRoot,
          workspacePaths: [consumerRoot],
          transcriptPath,
        }),
        encoding: 'utf8',
        env: {
          ...process.env,
          HOME: fakeHome,
          XDG_DATA_HOME: fakeXdg,
          EH_PROVIDER_SOURCE_ROOT: sourceRoot,
          AMBIENTE_SESSION: '1',
          EH_SESSION_SCOPE: 'ambiente',
          AMBIENTE_ALLOWED_WORKSPACES: JSON.stringify([extraDir]),
          EH_ALLOWED_ADDITIONAL_WORKSPACES: JSON.stringify([extraDir]),
          ...extraEnv,
        },
      });
    };

    const resA = runConsumer(consumerA, 'aaaa1111-1111-4111-8111-111111111111');
    assert.equal(resA.status, 0);
    assert.equal(fs.existsSync(path.join(consumerA, 'records', 'execution-history', 'index.md')), true);

    const resB = runConsumer(consumerB, 'bbbb2222-2222-4222-8222-222222222222');
    assert.equal(resB.status, 0);
    assert.equal(fs.existsSync(path.join(consumerB, 'records', 'execution-history', 'index.md')), true);

    // Nothing leaked into ambiente mirror
    assert.deepEqual(fs.readdirSync(ambMirror), []);
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('launcher enforces explicit profiles, rejects invalid schemas/profiles without fallback, and blocks forbiddenPaths (direct, descendant, ancestor, symlink)', () => {
  const fx = setupFixture();
  try {
    const workDir = path.join(fx.base, 'work-restricted');
    const workChild = path.join(workDir, 'repo-secret');
    const symlinkToWork = path.join(fx.base, 'link-to-work');
    fs.mkdirSync(workChild, { recursive: true });
    fs.symlinkSync(workDir, symlinkToWork);

    const profiledCfg = path.join(fx.base, 'launcher-profiles.json');
    fs.writeFileSync(
      profiledCfg,
      JSON.stringify({
        schemaVersion: '1.0',
        investigationExecuteRoot: fx.invRoot,
        privateCliPath: fx.privateCli,
        agyBinary: fx.agyStub,
        instructionFile: fx.instructionFile,
        profiles: {
          default: [fx.extraDirA],
          full: [fx.extraDirA, fx.extraDirB],
        },
        forbiddenPaths: [workDir],
      }),
    );

    // 1. Default profile selects minimal set only (not extraDirB)
    const defPlan = spawnSync(process.execPath, [LAUNCHER_BIN, '--config', profiledCfg, '--dry-run'], {
      cwd: fx.callerDir,
      encoding: 'utf8',
    });
    assert.equal(defPlan.status, 0);
    const defJson = JSON.parse(defPlan.stdout);
    assert.deepEqual(defJson.resolvedAddDirs, [fx.extraDirA]);

    // 2. Explicit --profile full selects full set
    const fullPlan = spawnSync(process.execPath, [LAUNCHER_BIN, '--config', profiledCfg, '--profile', 'full', '--dry-run'], {
      cwd: fx.callerDir,
      encoding: 'utf8',
    });
    assert.equal(fullPlan.status, 0);
    const fullJson = JSON.parse(fullPlan.stdout);
    assert.deepEqual(fullJson.resolvedAddDirs, [fx.extraDirA, fx.extraDirB]);

    // 3. Unknown --profile fails with LAUNCHER_PROFILE_NOT_FOUND (no fallback)
    const badProf = spawnSync(process.execPath, [LAUNCHER_BIN, '--config', profiledCfg, '--profile', 'nonexistent', '--dry-run'], {
      cwd: fx.callerDir,
      encoding: 'utf8',
    });
    assert.equal(badProf.status, 1);
    assert.ok(badProf.stderr.includes('LAUNCHER_PROFILE_NOT_FOUND:nonexistent'));

    // 4. Invalid schema in profiles or forbiddenPaths fails cleanly
    const badSchemaCfg = path.join(fx.base, 'bad-schema.json');
    fs.writeFileSync(
      badSchemaCfg,
      JSON.stringify({
        investigationExecuteRoot: fx.invRoot,
        profiles: ['not-an-object'],
      }),
    );
    const badSchemaRes = spawnSync(process.execPath, [LAUNCHER_BIN, '--config', badSchemaCfg, '--dry-run'], {
      cwd: fx.callerDir,
      encoding: 'utf8',
    });
    assert.equal(badSchemaRes.status, 1);
    assert.ok(badSchemaRes.stderr.includes('LAUNCHER_CONFIG_INVALID_SCHEMA:profiles'));

    // 5. Forbidden path cases: exact, descendant, ancestor, symlink
    for (const badCandidate of [workDir, workChild, fx.base, symlinkToWork]) {
      const fbCfg = path.join(fx.base, 'fb.json');
      fs.writeFileSync(
        fbCfg,
        JSON.stringify({
          investigationExecuteRoot: fx.invRoot,
          agyBinary: fx.agyStub,
          profiles: { default: [badCandidate] },
          forbiddenPaths: [workDir],
        }),
      );
      const fbRes = spawnSync(process.execPath, [LAUNCHER_BIN, '--config', fbCfg, '--dry-run'], {
        cwd: fx.callerDir,
        encoding: 'utf8',
      });
      assert.equal(fbRes.status, 1, `Expected forbidden block for ${badCandidate}`);
      assert.ok(fbRes.stderr.includes('LAUNCHER_FORBIDDEN_PATH_BLOCKED'));
    }

    // 6. Forbidden rootDir is also blocked
    const fbRootCfg = path.join(fx.base, 'fb-root.json');
    fs.writeFileSync(
      fbRootCfg,
      JSON.stringify({
        investigationExecuteRoot: fx.invRoot,
        agyBinary: fx.agyStub,
        profiles: { default: [fx.extraDirA] },
        forbiddenPaths: [fx.invRoot],
      }),
    );
    const fbRootRes = spawnSync(process.execPath, [LAUNCHER_BIN, '--config', fbRootCfg, '--dry-run'], {
      cwd: fx.callerDir,
      encoding: 'utf8',
    });
    assert.equal(fbRootRes.status, 1);
    assert.ok(fbRootRes.stderr.includes('LAUNCHER_FORBIDDEN_PATH_BLOCKED'));
  } finally {
    fs.rmSync(fx.base, { recursive: true, force: true });
  }
});
