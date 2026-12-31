import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  discoverProjectConversations,
  filterEventsByMutedRanges,
  filterEventsForCutSection,
  getSessionCutState,
  isConversationMutedOrSealed,
  muteConversation,
  readMutedSessions,
  readRegistryReadOnly,
  recoverConversations,
  registerActiveSession,
  resolveBootstrapConfig,
  resolveCanonicalCutRelPath,
  runBootstrapPipeline,
  unmuteConversation,
  verifyBootstrapStorage,
} from '../../tools/execution-history/index.mjs';

const REPO_ROOT = path.resolve(import.meta.dirname, '../..');

function makeTempEnv(prefix = 'eh-muted-') {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  const workspace = path.join(root, 'workspace');
  const centralDir = path.join(root, 'central');
  const mirrorDir = path.join(root, 'mirror');
  const stateDir = path.join(root, 'state');
  const sourceRoot = path.join(root, 'provider');
  fs.mkdirSync(workspace, { recursive: true });
  fs.mkdirSync(sourceRoot, { recursive: true });

  const config = resolveBootstrapConfig({
    expectedWorkspaceRoot: workspace,
    projectName: 'TestProj',
    projectIdentifier: 'testproj-12345678',
    directoryKey: 'TestProj-12345678',
    centralDir,
    mirrorDir,
    stateDir,
    allowedSourceRoots: [sourceRoot],
  });

  return { root, workspace, centralDir, mirrorDir, stateDir, sourceRoot, config };
}

function writeTranscript(sourceRoot, sessionId, events) {
  const brainDir = path.join(sourceRoot, 'brain', sessionId, '.system_generated', 'logs');
  fs.mkdirSync(brainDir, { recursive: true });
  const transcriptPath = path.join(brainDir, 'transcript.jsonl');
  const lines = events.map((ev) => JSON.stringify(ev)).join('\n') + '\n';
  fs.writeFileSync(transcriptPath, lines, 'utf8');
  return transcriptPath;
}

function appendHistoryEntry(sourceRoot, workspace, sessionId, ts = Date.now()) {
  const historyPath = path.join(sourceRoot, 'history.jsonl');
  const entry = {
    conversationId: sessionId,
    workspacePath: workspace,
    timestamp: ts,
    prompt: 'test prompt',
  };
  fs.appendFileSync(historyPath, `${JSON.stringify(entry)}\n`, 'utf8');
}

test('muted-sessions store: mute, sanitize reason, unmute, idempotency, and permissions', () => {
  const env = makeTempEnv();
  try {
    const empty = readMutedSessions(env.stateDir);
    assert.equal(empty.schemaVersion, '1.0');
    assert.deepEqual(empty.sessions, {});
    assert.equal(fs.existsSync(path.join(env.stateDir, 'muted-sessions.json')), false);

    const t1 = new Date('2026-12-22T12:00:00.000Z');
    const m1 = muteConversation(env.stateDir, 'conv-aaaa1111', {
      reason: 'secret ghp_abcdefghijklmnopqrstuvwxyz1234567890',
      cutRelativePath: 'cuts/2026/12/22/test_corte-01.md',
      now: () => t1,
    });
    assert.equal(m1.ok, true);
    assert.equal(m1.session.status, 'MUTED');
    assert.equal(m1.session.cutCount, 1);
    assert.equal(m1.session.cuts.length, 1);
    assert.equal(m1.session.ranges.length, 1);
    assert.equal(m1.session.ranges[0].endAt, null);
    assert.ok(!m1.session.ranges[0].reason.includes('ghp_abcdefghijklmnopqrstuvwxyz'));

    const fileStat = fs.statSync(path.join(env.stateDir, 'muted-sessions.json'));
    assert.equal(fileStat.mode & 0o777, 0o600);

    const status1 = isConversationMutedOrSealed(env.stateDir, 'conv-aaaa1111');
    assert.equal(status1.muted, true);
    assert.equal(status1.sealed, false);

    const t2 = new Date('2026-12-22T12:05:00.000Z');
    const u1 = unmuteConversation(env.stateDir, 'conv-aaaa1111', { now: () => t2 });
    assert.equal(u1.ok, true);
    assert.equal(u1.session.status, 'ACTIVE');
    assert.equal(u1.session.ranges[0].endAt, t2.toISOString());

    const u2 = unmuteConversation(env.stateDir, 'conv-aaaa1111', { now: () => t2 });
    assert.equal(u2.ok, false);
    assert.equal(u2.reason, 'NO_ACTIVE_CUT_FOR_CURRENT_SESSION');
  } finally {
    fs.rmSync(env.root, { recursive: true, force: true });
  }
});

test('Session Seal Guard: new session seals previous muted session and blocks accidental resume', () => {
  const env = makeTempEnv();
  try {
    const t1 = new Date('2026-12-22T12:00:00.000Z');
    muteConversation(env.stateDir, 'conv-old-1111', {
      reason: 'pausa antes de encerrar',
      now: () => t1,
    });

    const t2 = new Date('2026-12-22T12:10:00.000Z');
    const reg = registerActiveSession(env.stateDir, 'conv-new-2222', { now: () => t2 });
    assert.equal(reg.ok, true);
    assert.equal(reg.sealedPreviousId, 'conv-old-1111');

    const oldState = getSessionCutState(env.stateDir, 'conv-old-1111');
    assert.equal(oldState.status, 'SEALED');
    assert.equal(oldState.sealed, true);
    assert.equal(oldState.sealedReason, 'NEW_SESSION_STARTED');
    assert.equal(oldState.sealedByConversationId, 'conv-new-2222');

    // New session has no active cut of its own
    const resumeNew = unmuteConversation(env.stateDir, 'conv-new-2222');
    assert.equal(resumeNew.ok, false);
    assert.equal(resumeNew.reason, 'NO_ACTIVE_CUT_FOR_CURRENT_SESSION');

    // Old sealed session refuses normal resume
    const resumeOld = unmuteConversation(env.stateDir, 'conv-old-1111');
    assert.equal(resumeOld.ok, false);
    assert.equal(resumeOld.reason, 'SESSION_SEALED_CANNOT_RESUME');

    // Explicit forceSealed unlocks old session
    const forceRes = unmuteConversation(env.stateDir, 'conv-old-1111', { forceSealed: true });
    assert.equal(forceRes.ok, true);
    assert.equal(forceRes.session.status, 'ACTIVE');
    assert.equal(forceRes.session.sealed, false);
  } finally {
    fs.rmSync(env.root, { recursive: true, force: true });
  }
});

test('resolveCanonicalCutRelPath creates daily cuts/YYYY/MM/DD/..._corte-NN.md without overwriting', () => {
  const rel1 = resolveCanonicalCutRelPath({
    directoryKey: 'TestProj-12345678',
    projectIdentifier: 'testproj-12345678',
    conversationId: 'conv-1234567890',
    cutAt: '2026-12-22T15:00:00.000Z',
    timezone: 'America/Sao_Paulo',
    titleSlug: 'teste-corte',
    cutNumber: 1,
    existingCutPaths: [],
  });
  assert.match(rel1.relativePath, /^cuts\/2026\/12\/22\/.*_corte-01\.md$/);

  const rel2 = resolveCanonicalCutRelPath({
    directoryKey: 'TestProj-12345678',
    projectIdentifier: 'testproj-12345678',
    conversationId: 'conv-1234567890',
    cutAt: '2026-12-22T15:05:00.000Z',
    timezone: 'America/Sao_Paulo',
    titleSlug: 'teste-corte',
    cutNumber: 2,
    existingCutPaths: [rel1.relativePath],
  });
  assert.match(rel2.relativePath, /^cuts\/2026\/12\/22\/.*_corte-02\.md$/);
  assert.notEqual(rel1.relativePath, rel2.relativePath);
});

test('Pipeline + Cut -> Resume -> Cut: freezes during mute, omits muted range on resume, preserves cuts, passes verifier', () => {
  const env = makeTempEnv();
  try {
    const sid = 'conv-cycle-1111';
    const t0 = '2026-12-22T13:00:00.000Z';
    const t1 = '2026-12-22T13:01:00.000Z';
    const tCut1 = new Date('2026-12-22T13:02:00.000Z');
    const tMuted = '2026-12-22T13:03:00.000Z';
    const tResume = new Date('2026-12-22T13:04:00.000Z');
    const tAfter = '2026-12-22T13:05:00.000Z';
    const tCut2 = new Date('2026-12-22T13:06:00.000Z');

    const transcriptPath = writeTranscript(env.sourceRoot, sid, [
      { type: 'user', content: 'Turno inicial', created_at: t0 },
      { type: 'assistant', content: 'Resposta inicial', created_at: t1 },
    ]);
    appendHistoryEntry(env.sourceRoot, env.workspace, sid, Date.parse(t0));

    // Initial export
    const r0 = runBootstrapPipeline({
      payload: { conversationId: sid, workspacePaths: [env.workspace], transcriptPath, fullyIdle: true },
      config: env.config,
      now: () => new Date(t1),
    });
    assert.equal(r0.ok, true);
    const sessionFile = path.join(env.centralDir, r0.persistence.canonicalRelativePath);
    const contentBeforeCut = fs.readFileSync(sessionFile, 'utf8');
    assert.ok(contentBeforeCut.includes('Turno inicial'));

    // Cut #1 snapshot + mute
    const cut1Res = runBootstrapPipeline({
      payload: { conversationId: sid, workspacePaths: [env.workspace], transcriptPath, fullyIdle: true },
      config: env.config,
      saveCutSnapshot: true,
      ignoreMute: true,
      now: () => tCut1,
    });
    assert.equal(cut1Res.ok, true);
    assert.ok(fs.existsSync(cut1Res.cut.centralPath));
    assert.ok(fs.existsSync(cut1Res.cut.mirrorPath));
    muteConversation(env.stateDir, sid, {
      reason: 'pausa 1',
      cutRelativePath: cut1Res.cut.relativePath,
      now: () => tCut1,
    });

    // Append muted turn + run pipeline -> must skip and keep sessionFile untouched
    writeTranscript(env.sourceRoot, sid, [
      { type: 'user', content: 'Turno inicial', created_at: t0 },
      { type: 'assistant', content: 'Resposta inicial', created_at: t1 },
      { type: 'user', content: 'SEGREDO_DURANTE_CORTE', created_at: tMuted },
      { type: 'assistant', content: 'RESPOSTA_DURANTE_CORTE', created_at: tMuted },
    ]);
    const rMuted = runBootstrapPipeline({
      payload: { conversationId: sid, workspacePaths: [env.workspace], transcriptPath, fullyIdle: true },
      config: env.config,
      now: () => new Date(tMuted),
    });
    assert.equal(rMuted.ok, true);
    assert.equal(rMuted.skipped, true);
    assert.equal(rMuted.reason, 'CONVERSATION_MUTED');
    assert.equal(fs.readFileSync(sessionFile, 'utf8'), contentBeforeCut);

    // Discovery + verifier + recovery respect MUTED
    const reg = readRegistryReadOnly(env.stateDir);
    const discMuted = discoverProjectConversations({ config: env.config, registry: reg });
    assert.equal(discMuted.conversations[0].status, 'MUTED');
    const verMuted = verifyBootstrapStorage({ config: env.config, checkCoverage: true });
    assert.equal(verMuted.ok, true);
    assert.equal(verMuted.coverage.muted, 1);
    const recMuted = recoverConversations({ config: env.config, conversationId: sid, apply: true });
    assert.equal(recMuted.ok, false);
    assert.equal(recMuted.reason, 'CONVERSATION_MUTED');

    // Resume + new turn -> muted range events stay omitted!
    unmuteConversation(env.stateDir, sid, { now: () => tResume });
    writeTranscript(env.sourceRoot, sid, [
      { type: 'user', content: 'Turno inicial', created_at: t0 },
      { type: 'assistant', content: 'Resposta inicial', created_at: t1 },
      { type: 'user', content: 'SEGREDO_DURANTE_CORTE', created_at: tMuted },
      { type: 'assistant', content: 'RESPOSTA_DURANTE_CORTE', created_at: tMuted },
      { type: 'user', content: 'Turno pos retomada', created_at: tAfter },
      { type: 'assistant', content: 'Resposta pos retomada', created_at: tAfter },
    ]);
    const rAfter = runBootstrapPipeline({
      payload: { conversationId: sid, workspacePaths: [env.workspace], transcriptPath, fullyIdle: true },
      config: env.config,
      now: () => new Date(tAfter),
    });
    assert.equal(rAfter.ok, true);
    const contentAfterResume = fs.readFileSync(sessionFile, 'utf8');
    assert.ok(contentAfterResume.includes('Turno inicial'));
    assert.ok(contentAfterResume.includes('Turno pos retomada'));
    assert.ok(!contentAfterResume.includes('SEGREDO_DURANTE_CORTE'));
    assert.ok(!contentAfterResume.includes('RESPOSTA_DURANTE_CORTE'));

    // Cut #2 snapshot
    const cut2Res = runBootstrapPipeline({
      payload: { conversationId: sid, workspacePaths: [env.workspace], transcriptPath, fullyIdle: true },
      config: env.config,
      saveCutSnapshot: true,
      ignoreMute: true,
      now: () => tCut2,
    });
    assert.equal(cut2Res.ok, true);
    assert.notEqual(cut2Res.cut.relativePath, cut1Res.cut.relativePath);
    assert.ok(fs.existsSync(cut1Res.cut.centralPath));
    assert.ok(fs.existsSync(cut2Res.cut.centralPath));
  } finally {
    fs.rmSync(env.root, { recursive: true, force: true });
  }
});

test('filterEventsByMutedRanges filters closed ranges cleanly', () => {
  const res = filterEventsByMutedRanges(
    [
      { id: 1, timestamp: '2026-12-22T10:00:00.000Z' },
      { id: 2, timestamp: '2026-12-22T10:02:00.000Z' },
      { id: 3, timestamp: '2026-12-22T10:05:00.000Z' },
    ],
    [{ startAt: '2026-12-22T10:01:00.000Z', endAt: '2026-12-22T10:03:00.000Z' }],
  );
  assert.equal(res.omittedCount, 1);
  assert.deepEqual(res.events.map((e) => e.id), [1, 3]);
});

test('on-pre-invocation.mjs handles /corte, /retomar, and normal prompts with strict schema', () => {
  const env = makeTempEnv();
  try {
    const sid = 'conv-hook-1111';
    const transcriptPath = writeTranscript(env.sourceRoot, sid, [
      { type: 'user', content: '/corte motivo teste', created_at: '2026-12-22T14:00:00.000Z' },
    ]);
    const hookPath = path.join(REPO_ROOT, 'scripts', 'history', 'on-pre-invocation.mjs');
    const hookEnv = {
      ...process.env,
      EH_STATE_DIR: env.stateDir,
      EH_CENTRAL_DIR: env.centralDir,
      EH_MIRROR_DIR: env.mirrorDir,
      EH_PROVIDER_SOURCE_ROOT: env.sourceRoot,
    };

    const outCorte = execFileSync(process.execPath, [hookPath], {
      input: JSON.stringify({ conversationId: sid, invocationNum: 0, transcriptPath, workspacePaths: [REPO_ROOT] }),
      env: hookEnv,
      encoding: 'utf8',
    });
    const parsedCorte = JSON.parse(outCorte);
    assert.deepEqual(Object.keys(parsedCorte).sort(), ['injectSteps', 'terminationBehavior']);
    assert.equal(parsedCorte.terminationBehavior, 'terminate');
    assert.ok(parsedCorte.injectSteps[0].systemMessage.metadata.user_markdown.includes('Corte #1'));

    // Normal message while invocationNum === 0 -> empty pass-through
    const transcriptNormal = writeTranscript(env.sourceRoot, sid, [
      { type: 'user', content: 'ola mundo', created_at: '2026-12-22T14:01:00.000Z' },
    ]);
    const outNormal = execFileSync(process.execPath, [hookPath], {
      input: JSON.stringify({ conversationId: sid, invocationNum: 0, transcriptPath: transcriptNormal }),
      env: hookEnv,
      encoding: 'utf8',
    });
    assert.deepEqual(JSON.parse(outNormal), { injectSteps: [], terminationBehavior: '' });

    // /retomar -> resumes session
    const transcriptRetomar = writeTranscript(env.sourceRoot, sid, [
      { type: 'user', content: '/retomar', created_at: '2026-12-22T14:02:00.000Z' },
    ]);
    const outRetomar = execFileSync(process.execPath, [hookPath], {
      input: JSON.stringify({ conversationId: sid, invocationNum: 0, transcriptPath: transcriptRetomar }),
      env: hookEnv,
      encoding: 'utf8',
    });
    const parsedRetomar = JSON.parse(outRetomar);
    assert.equal(parsedRetomar.terminationBehavior, 'terminate');
    assert.ok(parsedRetomar.injectSteps[0].systemMessage.metadata.user_markdown.includes('retomado'));

    // !corte alias and <!-- EH_CMD:RETOMAR --> skill marker
    const transcriptBangCorte = writeTranscript(env.sourceRoot, sid, [
      { type: 'user', content: '!corte pausa via alias', created_at: '2026-12-22T14:03:00.000Z' },
    ]);
    const outBangCorte = execFileSync(process.execPath, [hookPath], {
      input: JSON.stringify({ conversationId: sid, invocationNum: 0, transcriptPath: transcriptBangCorte, workspacePaths: [REPO_ROOT] }),
      env: hookEnv,
      encoding: 'utf8',
    });
    assert.equal(JSON.parse(outBangCorte).terminationBehavior, 'terminate');

    const transcriptSkillRetomar = writeTranscript(env.sourceRoot, sid, [
      { type: 'user', content: '<!-- EH_CMD:RETOMAR -->\nRetomar registro', created_at: '2026-12-22T14:04:00.000Z' },
    ]);
    const outSkillRetomar = execFileSync(process.execPath, [hookPath], {
      input: JSON.stringify({ conversationId: sid, invocationNum: 0, transcriptPath: transcriptSkillRetomar }),
      env: hookEnv,
      encoding: 'utf8',
    });
    assert.equal(JSON.parse(outSkillRetomar).terminationBehavior, 'terminate');
  } finally {
    fs.rmSync(env.root, { recursive: true, force: true });
  }
});

test('cli.mjs --mute, --list-muted, and --unmute work with --scope ambiente', () => {
  const env = makeTempEnv();
  try {
    const cliPath = path.join(REPO_ROOT, 'scripts', 'history', 'cli.mjs');
    const sid = 'conv-cli-1111';
    const cliEnv = {
      ...process.env,
      EH_STATE_DIR: env.stateDir,
      EH_CENTRAL_DIR: env.centralDir,
      EH_PROVIDER_SOURCE_ROOT: env.sourceRoot,
    };

    const muteOut = execFileSync(
      process.execPath,
      [cliPath, '--mute', sid, '--reason', 'cli test', '--scope', 'ambiente', '--workspace', env.workspace],
      { env: cliEnv, encoding: 'utf8' },
    );
    const muteJson = JSON.parse(muteOut);
    assert.equal(muteJson.ok, true);
    assert.equal(muteJson.session.status, 'MUTED');

    const listOut = execFileSync(
      process.execPath,
      [cliPath, '--list-muted', '--scope', 'ambiente', '--workspace', env.workspace],
      { env: cliEnv, encoding: 'utf8' },
    );
    const listJson = JSON.parse(listOut);
    assert.equal(listJson.sessions[sid].status, 'MUTED');

    const unmuteOut = execFileSync(
      process.execPath,
      [cliPath, '--unmute', sid, '--scope', 'ambiente', '--workspace', env.workspace],
      { env: cliEnv, encoding: 'utf8' },
    );
    const unmuteJson = JSON.parse(unmuteOut);
    assert.equal(unmuteJson.ok, true);
    assert.equal(unmuteJson.session.status, 'ACTIVE');
  } finally {
    fs.rmSync(env.root, { recursive: true, force: true });
  }
});

test('filterEventsForCutSection supports delta, lastTurns, since/until, and full modes', () => {
  const events = [
    { type: 'USER_MESSAGE', timestamp: '2026-12-24T10:00:00.000Z', content: 'Turno 1' },
    { type: 'AGENT_RESPONSE', timestamp: '2026-12-24T10:00:05.000Z', content: 'Resp 1' },
    { type: 'USER_MESSAGE', timestamp: '2026-12-24T10:05:00.000Z', content: 'Turno 2' },
    { type: 'AGENT_RESPONSE', timestamp: '2026-12-24T10:05:05.000Z', content: 'Resp 2' },
    { type: 'USER_MESSAGE', timestamp: '2026-12-24T10:10:00.000Z', content: 'Turno 3' },
    { type: 'AGENT_RESPONSE', timestamp: '2026-12-24T10:10:05.000Z', content: 'Resp 3' },
  ];

  const lastOne = filterEventsForCutSection(events, { lastTurns: 1 });
  assert.equal(lastOne.effectiveMode, 'last-turns');
  assert.equal(lastOne.events.length, 2);
  assert.equal(lastOne.events[0].content, 'Turno 3');
  assert.equal(lastOne.omittedBeforeCount, 4);

  const ranged = filterEventsForCutSection(events, {
    since: '2026-12-24T10:05:00.000Z',
    until: '2026-12-24T10:06:00.000Z',
  });
  assert.equal(ranged.effectiveMode, 'range');
  assert.equal(ranged.events.length, 2);
  assert.equal(ranged.events[0].content, 'Turno 2');

  const delta = filterEventsForCutSection(events, {
    cutMode: 'delta',
    cutState: {
      cuts: [{ createdAt: '2026-12-24T10:02:00.000Z' }],
      ranges: [{ startAt: '2026-12-24T10:02:00.000Z', endAt: '2026-12-24T10:08:00.000Z' }],
    },
  });
  assert.equal(delta.effectiveMode, 'delta');
  assert.equal(delta.events.length, 2);
  assert.equal(delta.events[0].content, 'Turno 3');

  const full = filterEventsForCutSection(events, {
    cutMode: 'full',
    cutState: { cuts: [{ createdAt: '2026-12-24T10:08:00.000Z' }] },
  });
  assert.equal(full.effectiveMode, 'full');
  assert.equal(full.events.length, 6);
});

test('runBootstrapPipeline saveCutSnapshot scopes by lastTurns and delta without leaking prior turns', () => {
  const env = makeTempEnv();
  try {
    const sid = 'conv-section-1111';
    const transcriptPath = writeTranscript(env.sourceRoot, sid, [
      { type: 'USER_INPUT', content: 'Assunto antigo templates', created_at: '2026-12-24T10:00:00.000Z' },
      { type: 'PLANNER_RESPONSE', content: 'Resposta antiga templates', created_at: '2026-12-24T10:00:10.000Z' },
      { type: 'USER_INPUT', content: 'Investigacao profunda extensao', created_at: '2026-12-24T10:10:00.000Z' },
      { type: 'PLANNER_RESPONSE', content: 'Resultado investigacao extensao', created_at: '2026-12-24T10:10:10.000Z' },
    ]);
    appendHistoryEntry(env.sourceRoot, env.workspace, sid, Date.parse('2026-12-24T10:00:00.000Z'));

    // 1) --last-turns 1 captura apenas a secao da investigacao
    const cutLast = runBootstrapPipeline({
      payload: { conversationId: sid, workspacePaths: [env.workspace], transcriptPath, fullyIdle: true },
      config: env.config,
      saveCutSnapshot: true,
      ignoreMute: true,
      cutScope: { mode: 'delta', lastTurns: 1 },
      now: () => new Date('2026-12-24T10:11:00.000Z'),
    });
    assert.equal(cutLast.ok, true);
    assert.equal(cutLast.cut.scope.mode, 'last-turns');
    assert.ok(cutLast.cut.scope.omittedBeforeCount >= 1);
    const mdLast = fs.readFileSync(cutLast.cut.centralPath, 'utf8');
    assert.ok(mdLast.includes('Investigacao profunda extensao'));
    assert.ok(!mdLast.includes('Assunto antigo templates'));

    // 2) Registra corte e retoma; proximo corte em modo delta padrao captura apenas novos turnos
    muteConversation(env.stateDir, sid, {
      cutRelativePath: cutLast.cut.relativePath,
      now: () => new Date('2026-12-24T10:11:00.000Z'),
    });
    unmuteConversation(env.stateDir, sid, { now: () => new Date('2026-12-24T10:12:00.000Z') });

    writeTranscript(env.sourceRoot, sid, [
      { type: 'USER_INPUT', content: 'Assunto antigo templates', created_at: '2026-12-24T10:00:00.000Z' },
      { type: 'PLANNER_RESPONSE', content: 'Resposta antiga templates', created_at: '2026-12-24T10:00:10.000Z' },
      { type: 'USER_INPUT', content: 'Investigacao profunda extensao', created_at: '2026-12-24T10:10:00.000Z' },
      { type: 'PLANNER_RESPONSE', content: 'Resultado investigacao extensao', created_at: '2026-12-24T10:10:10.000Z' },
      { type: 'USER_INPUT', content: 'Nova secao pos retomada', created_at: '2026-12-24T10:15:00.000Z' },
      { type: 'PLANNER_RESPONSE', content: 'Resposta pos retomada', created_at: '2026-12-24T10:15:10.000Z' },
    ]);

    const cutDelta = runBootstrapPipeline({
      payload: { conversationId: sid, workspacePaths: [env.workspace], transcriptPath, fullyIdle: true },
      config: env.config,
      saveCutSnapshot: true,
      ignoreMute: true,
      now: () => new Date('2026-12-24T10:16:00.000Z'),
    });
    assert.equal(cutDelta.ok, true);
    assert.equal(cutDelta.cut.scope.mode, 'delta');
    const mdDelta = fs.readFileSync(cutDelta.cut.centralPath, 'utf8');
    assert.ok(mdDelta.includes('Nova secao pos retomada'));
    assert.ok(!mdDelta.includes('Assunto antigo templates'));
    assert.ok(!mdDelta.includes('Investigacao profunda extensao'));
  } finally {
    fs.rmSync(env.root, { recursive: true, force: true });
  }
});

test('on-pre-invocation.mjs parses /corte --last-turns 1 and scopes snapshot', () => {
  const env = makeTempEnv();
  try {
    const hookPath = path.join(REPO_ROOT, 'scripts', 'history', 'on-pre-invocation.mjs');
    const sid = 'conv-hook-sec-1';
    const transcriptPath = writeTranscript(env.sourceRoot, sid, [
      { type: 'USER_INPUT', content: 'Assunto inicial', created_at: '2026-12-24T10:00:00.000Z' },
      { type: 'PLANNER_RESPONSE', content: 'Resp inicial', created_at: '2026-12-24T10:00:05.000Z' },
      { type: 'USER_INPUT', content: 'Secao alvo corte', created_at: '2026-12-24T10:05:00.000Z' },
      { type: 'PLANNER_RESPONSE', content: 'Resp secao alvo', created_at: '2026-12-24T10:05:05.000Z' },
    ]);
    appendHistoryEntry(env.sourceRoot, REPO_ROOT, sid, Date.parse('2026-12-24T10:00:00.000Z'));

    const res = execFileSync(
      process.execPath,
      [hookPath],
      {
        input: JSON.stringify({
          invocationNum: 0,
          conversationId: sid,
          transcriptPath,
          lastUserInput: '/corte --last-turns 1 secao investigacao',
          workspacePaths: [REPO_ROOT],
        }),
        env: {
          ...process.env,
          EH_STATE_DIR: env.stateDir,
          EH_CENTRAL_DIR: env.centralDir,
          EH_PROVIDER_SOURCE_ROOT: env.sourceRoot,
          EH_EXPECTED_WORKSPACE_ROOT: env.workspace,
        },
        encoding: 'utf8',
      },
    );
    const out = JSON.parse(res);
    assert.equal(out.terminationBehavior, 'terminate');
    assert.ok(out.injectSteps[0].systemMessage.metadata.user_markdown.includes('Escopo do snapshot: `last-turns`'));

    const state = getSessionCutState(env.stateDir, sid);
    const cutFile = path.join(env.centralDir, state.cuts[0].relativePath);
    const cutMd = fs.readFileSync(cutFile, 'utf8');
    assert.ok(cutMd.includes('Secao alvo corte'));
    assert.ok(!cutMd.includes('Assunto inicial'));
  } finally {
    fs.rmSync(env.root, { recursive: true, force: true });
  }
});

test('on-pre-invocation.mjs honors AMBIENTE_ALLOWED_WORKSPACES in ambiente scope and warns when snapshot fails', () => {
  const env = makeTempEnv();
  const extraWorkspace = fs.mkdtempSync(path.join(os.tmpdir(), 'eh-extra-ws-'));
  try {
    const hookPath = path.join(REPO_ROOT, 'scripts', 'ambiente-on-pre-invocation.mjs');

    // 1) Sem AMBIENTE_ALLOWED_WORKSPACES, workspace extra gera aviso explícito de falha do snapshot
    const sidFail = 'conv-hook-amb-fail';
    const transcriptFail = writeTranscript(env.sourceRoot, sidFail, [
      { type: 'USER_INPUT', content: 'Sessao ambiente sem allowlist', created_at: '2026-12-29T21:00:00.000Z' },
    ]);
    appendHistoryEntry(env.sourceRoot, REPO_ROOT, sidFail, Date.parse('2026-12-29T21:00:00.000Z'));

    const resFail = execFileSync(process.execPath, [hookPath], {
      input: JSON.stringify({
        invocationNum: 0,
        conversationId: sidFail,
        transcriptPath: transcriptFail,
        lastUserInput: '/corte',
        workspacePaths: [REPO_ROOT, extraWorkspace],
      }),
      env: {
        ...process.env,
        EH_SESSION_SCOPE: 'ambiente',
        AMBIENTE_ALLOWED_WORKSPACES: '',
        EH_STATE_DIR: env.stateDir,
        EH_CENTRAL_DIR: env.centralDir,
        EH_PROVIDER_SOURCE_ROOT: env.sourceRoot,
        EH_EXPECTED_WORKSPACE_ROOT: REPO_ROOT,
      },
      encoding: 'utf8',
    });
    const outFail = JSON.parse(resFail);
    const mdFail = outFail.injectSteps[0].systemMessage.metadata.user_markdown;
    assert.ok(mdFail.includes('Aviso: snapshot não gerado'));
    assert.ok(!mdFail.includes('Snapshot salvo em:'));

    // 2) Com AMBIENTE_ALLOWED_WORKSPACES contendo o workspace extra, snapshot é salvo em cuts/
    const sidOk = 'conv-hook-amb-ok';
    const transcriptOk = writeTranscript(env.sourceRoot, sidOk, [
      { type: 'USER_INPUT', content: 'Sessao ambiente autorizada', created_at: '2026-12-29T21:05:00.000Z' },
    ]);
    appendHistoryEntry(env.sourceRoot, REPO_ROOT, sidOk, Date.parse('2026-12-29T21:05:00.000Z'));

    const resOk = execFileSync(process.execPath, [hookPath], {
      input: JSON.stringify({
        invocationNum: 0,
        conversationId: sidOk,
        transcriptPath: transcriptOk,
        lastUserInput: '/corte',
        workspacePaths: [REPO_ROOT, extraWorkspace],
      }),
      env: {
        ...process.env,
        EH_SESSION_SCOPE: 'ambiente',
        AMBIENTE_ALLOWED_WORKSPACES: JSON.stringify([extraWorkspace]),
        EH_STATE_DIR: env.stateDir,
        EH_CENTRAL_DIR: env.centralDir,
        EH_PROVIDER_SOURCE_ROOT: env.sourceRoot,
        EH_EXPECTED_WORKSPACE_ROOT: REPO_ROOT,
      },
      encoding: 'utf8',
    });
    const outOk = JSON.parse(resOk);
    const mdOk = outOk.injectSteps[0].systemMessage.metadata.user_markdown;
    assert.ok(mdOk.includes('Snapshot salvo em:'));
    assert.ok(!mdOk.includes('Aviso: snapshot não gerado'));

    const stateOk = getSessionCutState(env.stateDir, sidOk);
    assert.equal(stateOk.cuts.length, 1);
    assert.match(stateOk.cuts[0].relativePath, /^cuts\/\d{4}\/\d{2}\/\d{2}\//);
    assert.ok(fs.existsSync(path.join(env.centralDir, stateOk.cuts[0].relativePath)));
  } finally {
    fs.rmSync(env.root, { recursive: true, force: true });
    fs.rmSync(extraWorkspace, { recursive: true, force: true });
  }
});
