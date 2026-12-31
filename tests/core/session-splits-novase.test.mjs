/**
 * @fileoverview Testes da divisão lógica de sessões (`/novase`, `session-splits.mjs`, hooks, CLI, recovery e Starter Kit).
 */

import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  filterEventsForSessionSegment,
  getActiveSessionSegment,
  getSegmentByLogicalId,
  NOVASE_COMMAND_MARKER,
  parseNovaseCommand,
  readRegistryReadOnly,
  readSessionSplits,
  reconcileStorage,
  recoverConversations,
  resolveBootstrapConfig,
  startNewLogicalSession,
  verifyBootstrapStorage,
} from '../../tools/execution-history/index.mjs';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const DIST_ROOT = path.join(REPO_ROOT, 'dist', 'starter-kit');

function makeTempEnv() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'eh-novase-test-'));
  const workspace = path.join(root, 'workspace');
  const sourceRoot = path.join(root, 'provider-source');
  const stateDir = path.join(root, 'state');
  const centralDir = path.join(root, 'central');
  const mirrorDir = path.join(workspace, 'records', 'execution-history');
  fs.mkdirSync(workspace, { recursive: true });
  fs.mkdirSync(path.join(sourceRoot, 'brain'), { recursive: true });
  fs.mkdirSync(stateDir, { recursive: true });
  fs.mkdirSync(centralDir, { recursive: true });
  fs.mkdirSync(mirrorDir, { recursive: true });
  const config = resolveBootstrapConfig({
    expectedWorkspaceRoot: workspace,
    stateDir,
    centralDir,
    mirrorDir,
    allowedSourceRoots: [sourceRoot],
  });
  return { root, workspace, sourceRoot, stateDir, centralDir, mirrorDir, config };
}

function writeTranscript(sourceRoot, conversationId, lines) {
  const logsDir = path.join(sourceRoot, 'brain', conversationId, '.system_generated', 'logs');
  fs.mkdirSync(logsDir, { recursive: true });
  const filePath = path.join(logsDir, 'transcript_full.jsonl');
  fs.writeFileSync(filePath, `${lines.map((l) => JSON.stringify(l)).join('\n')}\n`, 'utf8');
  return filePath;
}

function appendHistoryEntry(sourceRoot, workspace, conversationId, timestampMs) {
  const historyPath = path.join(sourceRoot, 'history.jsonl');
  fs.appendFileSync(
    historyPath,
    `${JSON.stringify({ workspace, conversationId, timestamp: timestampMs })}\n`,
    'utf8',
  );
}

test('parseNovaseCommand and session-splits store enforce 0o600, atomic split, and reverse lookup', () => {
  assert.deepEqual(parseNovaseCommand('/novase'), { matched: true, title: null });
  assert.deepEqual(parseNovaseCommand('  /NOVASE   Refatorar autenticacao  '), {
    matched: true,
    title: 'Refatorar autenticacao',
  });
  assert.deepEqual(parseNovaseCommand('ola /novase'), { matched: false, title: null });
  assert.deepEqual(parseNovaseCommand(null), { matched: false, title: null });

  const env = makeTempEnv();
  try {
    const physId = 'conv-phys-0001';
    const t1 = new Date('2026-12-31T10:00:00.000Z');
    const r1 = startNewLogicalSession(env.stateDir, physId, {
      title: 'Segunda secao',
      now: () => t1,
    });
    assert.equal(r1.ok, true);
    assert.equal(r1.previousLogicalId, physId);
    assert.equal(r1.segment.segmentNumber, 2);
    assert.equal(r1.segment.startedAt, '2026-12-31T10:00:00.000Z');
    assert.equal(r1.segment.endedAt, null);
    assert.equal(r1.segment.title, 'Segunda secao');

    const splitsPath = path.join(env.stateDir, 'session-splits.json');
    const mode = fs.statSync(splitsPath).mode & 0o777;
    assert.equal(mode, 0o600);

    const active = getActiveSessionSegment(env.stateDir, physId);
    assert.equal(active.activeLogicalId, r1.logicalConversationId);

    const rev1 = getSegmentByLogicalId(env.stateDir, physId);
    assert.equal(rev1.isActive, false);
    assert.equal(rev1.segment.segmentNumber, 1);
    assert.equal(rev1.segment.endedAt, '2026-12-31T10:00:00.000Z');

    const t2 = new Date('2026-12-31T11:00:00.000Z');
    const r2 = startNewLogicalSession(env.stateDir, physId, {
      title: 'Terceira secao',
      now: () => t2,
    });
    assert.equal(r2.ok, true);
    assert.equal(r2.previousLogicalId, r1.logicalConversationId);
    assert.equal(r2.segment.segmentNumber, 3);

    const store = readSessionSplits(env.stateDir);
    assert.equal(store.physicalConversations[physId].segments.length, 3);
    assert.equal(store.physicalConversations[physId].segments[1].endedAt, '2026-12-31T11:00:00.000Z');
  } finally {
    fs.rmSync(env.root, { recursive: true, force: true });
  }
});

test('filterEventsForSessionSegment isolates window [startedAt, endedAt) and strips /novase prompts/markers', () => {
  const events = [
    { eventId: 'e1', canonicalType: 'USER_INPUT', timestamp: '2026-12-31T09:00:00.000Z', payload: { content: 'Turno 1' } },
    { eventId: 'e2', canonicalType: 'MODEL_RESPONSE', timestamp: '2026-12-31T09:00:05.000Z', payload: { content: 'Resp 1' } },
    { eventId: 'e3', canonicalType: 'USER_INPUT', timestamp: '2026-12-31T10:00:00.000Z', payload: { content: '<USER_REQUEST>\n/novase Nova fase\n</USER_REQUEST>' } },
    { eventId: 'e4', canonicalType: 'SYSTEM_MESSAGE', timestamp: '2026-12-31T10:00:01.000Z', payload: { content: NOVASE_COMMAND_MARKER } },
    { eventId: 'e5', canonicalType: 'USER_INPUT', timestamp: '2026-12-31T10:05:00.000Z', payload: { content: 'Turno 2' } },
  ];

  const seg1 = filterEventsForSessionSegment(events, {
    startedAt: null,
    endedAt: '2026-12-31T10:00:00.000Z',
  });
  assert.deepEqual(seg1.events.map((e) => e.eventId), ['e1', 'e2']);
  assert.equal(seg1.events[0].consolidatedOrder, 1);
  assert.equal(seg1.events[1].consolidatedOrder, 2);

  const seg2 = filterEventsForSessionSegment(events, {
    startedAt: '2026-12-31T10:00:00.000Z',
    endedAt: null,
  });
  assert.deepEqual(seg2.events.map((e) => e.eventId), ['e5']);
  assert.equal(seg2.events[0].consolidatedOrder, 1);
});

test('end-to-end /novase flow: PreInvocation -> Stop (TERMINAL_CUSTOM_HOOK) -> empty Stop -> new turn -> verifyBootstrapStorage', () => {
  const env = makeTempEnv();
  try {
    const preHook = path.join(REPO_ROOT, 'scripts', 'history', 'on-pre-invocation.mjs');
    const stopHook = path.join(REPO_ROOT, 'scripts', 'history', 'on-stop.mjs');
    const physId = 'conv-e2e-novase-1';
    const hookEnv = {
      ...process.env,
      EH_STATE_DIR: env.stateDir,
      EH_CENTRAL_DIR: env.centralDir,
      EH_MIRROR_DIR: env.mirrorDir,
      EH_PROVIDER_SOURCE_ROOT: env.sourceRoot,
      EH_EXPECTED_WORKSPACE_ROOT: env.workspace,
    };

    const transcriptPath = writeTranscript(env.sourceRoot, physId, [
      { type: 'USER_INPUT', content: 'Assunto inicial da sessao', created_at: '2026-12-31T09:00:00.000Z' },
      { type: 'PLANNER_RESPONSE', content: 'Resposta inicial', created_at: '2026-12-31T09:00:05.000Z' },
    ]);
    appendHistoryEntry(env.sourceRoot, REPO_ROOT, physId, Date.parse('2026-12-31T09:00:00.000Z'));
    const repoScopedConfig = resolveBootstrapConfig({
      expectedWorkspaceRoot: REPO_ROOT,
      stateDir: env.stateDir,
      centralDir: env.centralDir,
      mirrorDir: env.mirrorDir,
      allowedSourceRoots: [env.sourceRoot],
    });

    // 1. PreInvocation com /novase
    const preOut = JSON.parse(
      execFileSync(process.execPath, [preHook], {
        input: JSON.stringify({
          invocationNum: 0,
          conversationId: physId,
          transcriptPath,
          lastUserInput: '/novase Fase dois',
          workspacePaths: [REPO_ROOT],
        }),
        env: hookEnv,
        encoding: 'utf8',
      }),
    );
    assert.equal(preOut.terminationBehavior, 'terminate');
    assert.equal(preOut.injectSteps[0].systemMessage.systemMessage, NOVASE_COMMAND_MARKER);
    assert.match(preOut.injectSteps[0].systemMessage.metadata.user_markdown, /Nova sessão iniciada/);

    // 2. Stop disparado pelo TERMINAL_CUSTOM_HOOK -> deve pular pipeline
    const stopHookOut = JSON.parse(
      execFileSync(process.execPath, [stopHook], {
        input: JSON.stringify({
          conversationId: physId,
          transcriptPath,
          lastUserInput: '/novase Fase dois',
          terminationReason: 'TERMINAL_CUSTOM_HOOK',
          workspacePaths: [REPO_ROOT],
        }),
        env: hookEnv,
        encoding: 'utf8',
      }),
    );
    assert.deepEqual(stopHookOut, { decision: 'allow' });

    const regAfterSplit = readRegistryReadOnly(env.stateDir);
    assert.ok(regAfterSplit?.conversations?.[physId]);
    const active = getActiveSessionSegment(env.stateDir, physId);
    assert.ok(active && active.activeLogicalId !== physId);
    assert.equal(regAfterSplit.conversations[active.activeLogicalId], undefined);

    // 3. Stop sem turno real após /novase -> não cria arquivo vazio (NEW_SESSION_AWAITING_FIRST_TURN)
    writeTranscript(env.sourceRoot, physId, [
      { type: 'USER_INPUT', content: 'Assunto inicial da sessao', created_at: '2026-12-31T09:00:00.000Z' },
      { type: 'PLANNER_RESPONSE', content: 'Resposta inicial', created_at: '2026-12-31T09:00:05.000Z' },
      { type: 'USER_INPUT', content: '/novase Fase dois', created_at: new Date().toISOString() },
    ]);
    execFileSync(process.execPath, [stopHook], {
      input: JSON.stringify({
        conversationId: physId,
        transcriptPath,
        workspacePaths: [REPO_ROOT],
      }),
      env: hookEnv,
      encoding: 'utf8',
    });
    const regBeforeTurn = readRegistryReadOnly(env.stateDir);
    assert.equal(regBeforeTurn.conversations[active.activeLogicalId], undefined);

    // Verificação ainda deve passar enquanto aguarda primeiro turno
    const verifyAwaiting = verifyBootstrapStorage({ config: repoScopedConfig, checkCoverage: true });
    assert.equal(verifyAwaiting.ok, true, JSON.stringify(verifyAwaiting));

    // 4. Novo turno real após /novase -> cria segundo arquivo independente e promove latest.md
    const afterIso = new Date(Date.now() + 2000).toISOString();
    const afterRespIso = new Date(Date.now() + 3000).toISOString();
    writeTranscript(env.sourceRoot, physId, [
      { type: 'USER_INPUT', content: 'Assunto inicial da sessao', created_at: '2026-12-31T09:00:00.000Z' },
      { type: 'PLANNER_RESPONSE', content: 'Resposta inicial', created_at: '2026-12-31T09:00:05.000Z' },
      { type: 'USER_INPUT', content: '/novase Fase dois', created_at: active.segment.startedAt },
      { type: 'USER_INPUT', content: 'Primeira pergunta da fase dois', created_at: afterIso },
      { type: 'PLANNER_RESPONSE', content: 'Resposta da fase dois', created_at: afterRespIso },
    ]);

    execFileSync(process.execPath, [stopHook], {
      input: JSON.stringify({
        conversationId: physId,
        transcriptPath,
        workspacePaths: [REPO_ROOT],
      }),
      env: hookEnv,
      encoding: 'utf8',
    });

    const regFinal = readRegistryReadOnly(env.stateDir);
    assert.ok(regFinal.conversations[physId]);
    assert.ok(regFinal.conversations[active.activeLogicalId]);
    assert.equal(regFinal.latestConversationId, active.activeLogicalId);

    const md1 = fs.readFileSync(path.join(env.centralDir, regFinal.conversations[physId].canonicalRelativePath), 'utf8');
    const md2 = fs.readFileSync(path.join(env.centralDir, regFinal.conversations[active.activeLogicalId].canonicalRelativePath), 'utf8');
    assert.ok(md1.includes('Assunto inicial da sessao'));
    assert.ok(!md1.includes('Primeira pergunta da fase dois'));
    assert.ok(md2.includes('Primeira pergunta da fase dois'));
    assert.ok(md2.includes('Fase dois'));
    assert.ok(!md2.includes('Assunto inicial da sessao'));
    assert.ok(!md2.includes('/novase Fase dois'));

    const verifyFinal = verifyBootstrapStorage({ config: repoScopedConfig, checkCoverage: true });
    assert.equal(verifyFinal.ok, true, JSON.stringify(verifyFinal));
  } finally {
    fs.rmSync(env.root, { recursive: true, force: true });
  }
});

test('cli.mjs --new-session, --export <logicalId>, reconcileStorage, and recoverConversations work with multiple segments', () => {
  const env = makeTempEnv();
  try {
    const cliPath = path.join(REPO_ROOT, 'scripts', 'history', 'cli.mjs');
    const physId = 'conv-cli-novase-1';
    const cliEnv = {
      ...process.env,
      EH_STATE_DIR: env.stateDir,
      EH_CENTRAL_DIR: env.centralDir,
      EH_MIRROR_DIR: env.mirrorDir,
      EH_PROVIDER_SOURCE_ROOT: env.sourceRoot,
      EH_EXPECTED_WORKSPACE_ROOT: env.workspace,
    };

    writeTranscript(env.sourceRoot, physId, [
      { type: 'USER_INPUT', content: 'Msg segmento 1', created_at: '2026-12-30T10:00:00.000Z' },
      { type: 'PLANNER_RESPONSE', content: 'Resp segmento 1', created_at: '2026-12-30T10:00:05.000Z' },
    ]);
    appendHistoryEntry(env.sourceRoot, env.workspace, physId, Date.parse('2026-12-30T10:00:00.000Z'));

    // Exporta segmento 1
    execFileSync(process.execPath, [cliPath, '--export', physId, '--workspace', env.workspace], {
      env: cliEnv,
      encoding: 'utf8',
    });

    // Cria segmento 2 via CLI
    const newSessOut = JSON.parse(
      execFileSync(
        process.execPath,
        [cliPath, '--new-session', physId, '--title', 'Sessao via CLI', '--workspace', env.workspace],
        { env: cliEnv, encoding: 'utf8' },
      ),
    );
    assert.equal(newSessOut.ok, true);
    const logical2 = newSessOut.logicalConversationId;

    const seg2Start = new Date(Date.parse(newSessOut.segment.startedAt) + 2000).toISOString();
    writeTranscript(env.sourceRoot, physId, [
      { type: 'USER_INPUT', content: 'Msg segmento 1', created_at: '2026-12-30T10:00:00.000Z' },
      { type: 'PLANNER_RESPONSE', content: 'Resp segmento 1', created_at: '2026-12-30T10:00:05.000Z' },
      { type: 'USER_INPUT', content: 'Msg segmento 2', created_at: seg2Start },
      { type: 'PLANNER_RESPONSE', content: 'Resp segmento 2', created_at: new Date(Date.parse(seg2Start) + 1000).toISOString() },
    ]);

    // Exporta segmento 2 explicitamente pelo logicalId
    const export2 = JSON.parse(
      execFileSync(process.execPath, [cliPath, '--export', logical2, '--workspace', env.workspace], {
        env: cliEnv,
        encoding: 'utf8',
      }),
    );
    assert.equal(export2.ok, true);

    // Reconciliação após remoção de espelho de um segmento
    const reg = readRegistryReadOnly(env.stateDir);
    fs.rmSync(path.join(env.mirrorDir, reg.conversations[logical2].canonicalRelativePath));
    const recAudit = reconcileStorage({ config: env.config, apply: false });
    assert.ok(recAudit.findings.includes(`STALE_OR_MISSING_MIRROR:${logical2}`));
    const recApply = reconcileStorage({ config: env.config, apply: true });
    assert.equal(recApply.ok, true);
    assert.equal(verifyBootstrapStorage({ config: env.config, checkCoverage: true }).ok, true);

    // Recovery direcionado para segmento 1 fechado (exactLogicalSegment)
    const recoverRes = recoverConversations({ config: env.config, conversationId: physId, apply: true });
    assert.equal(recoverRes.ok, true);
    assert.equal(recoverRes.results[0].conversationId, physId);
  } finally {
    fs.rmSync(env.root, { recursive: true, force: true });
  }
});

test('init.mjs registers PreInvocation hook preserving third-party hooks and dist/starter-kit includes session-splits + on-pre-invocation', () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'eh-init-pre-'));
  try {
    const projectDir = path.join(base, 'consumer');
    fs.mkdirSync(path.join(projectDir, '.agents'), { recursive: true });
    fs.cpSync(path.join(DIST_ROOT, 'tools'), path.join(projectDir, 'tools'), { recursive: true });
    fs.cpSync(path.join(DIST_ROOT, 'scripts'), path.join(projectDir, 'scripts'), { recursive: true });

    fs.writeFileSync(
      path.join(projectDir, '.agents', 'hooks.json'),
      JSON.stringify({ customTool: { PreInvocation: [{ type: 'command', command: 'echo hi' }] } }, null, 2),
    );

    const applyRes = spawnSync(
      process.execPath,
      [path.join(projectDir, 'scripts/history/init.mjs'), '--apply', '--target', projectDir],
      { encoding: 'utf8' },
    );
    assert.equal(applyRes.status, 0, applyRes.stderr);

    const hooks = JSON.parse(fs.readFileSync(path.join(projectDir, '.agents', 'hooks.json'), 'utf8'));
    assert.ok(hooks.customTool);
    assert.equal(
      hooks['execution-history-bootstrap'].PreInvocation[0].command,
      'node ../scripts/history/on-pre-invocation.mjs',
    );
    assert.equal(
      hooks['execution-history-bootstrap'].Stop[0].command,
      'node ../scripts/history/on-stop.mjs',
    );

    const distManifest = JSON.parse(fs.readFileSync(path.join(DIST_ROOT, 'distribution-manifest.json'), 'utf8'));
    const paths = new Set(distManifest.files.map((f) => f.path));
    assert.ok(paths.has('tools/execution-history/storage/session-splits.mjs'));
    assert.ok(paths.has('scripts/history/on-pre-invocation.mjs'));
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});
