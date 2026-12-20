/**
 * @fileoverview Testes de persistência canônica, idempotência, concorrência, `latest.md`,
 * proteção contra regressão, dry-run, recuperação e reorganização.
 *
 * Escopo: testes determinísticos com fixtures sintéticas em diretórios temporários isolados.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { resolveBootstrapConfig } from '../../tools/execution-history/config.mjs';
import { runBootstrapPipeline } from '../../tools/execution-history/pipeline.mjs';
import { recoverConversations } from '../../tools/execution-history/recovery.mjs';
import { reorganizeLegacyLayout } from '../../tools/execution-history/reorganize.mjs';
import { withLock } from '../../tools/execution-history/storage/locks.mjs';
import { reconcileStorage } from '../../tools/execution-history/storage/reconciler.mjs';
import { verifyBootstrapStorage } from '../../tools/execution-history/storage/verifier.mjs';

function makeSandbox() {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'eh-pcr-'));
  const projectAlpha = path.join(base, 'project-alpha');
  const sourceRoot = path.join(base, 'provider-sources');
  const centralDir = path.join(base, 'central');
  const mirrorDir = path.join(projectAlpha, 'records', 'execution-history');
  const stateDir = path.join(base, 'state');

  fs.mkdirSync(projectAlpha, { recursive: true });
  fs.mkdirSync(sourceRoot, { recursive: true });

  const config = resolveBootstrapConfig({
    expectedWorkspaceRoot: projectAlpha,
    centralDir,
    mirrorDir,
    stateDir,
    allowedSourceRoots: [sourceRoot],
  });
  return { base, projectAlpha, sourceRoot, config };
}

/**
 * Propriedade: regra "uma conversa, um arquivo", estabilidade na meia-noite e idempotência.
 */
test('EH-P05 & EH-P10: updates same canonical file across turns and midnight, and stays idempotent', () => {
  const { base, projectAlpha, sourceRoot, config } = makeSandbox();
  try {
    const logs = path.join(sourceRoot, 'brain', 'conv-turns-1', '.system_generated', 'logs');
    fs.mkdirSync(logs, { recursive: true });
    const tPath = path.join(logs, 'transcript_full.jsonl');

    // Turno 1 às 23:55 BRT (02:55 UTC do dia seguinte, ou 2026-12-16 23:55-03:00 = 2026-12-17T02:55:00Z)
    fs.writeFileSync(
      tPath,
      JSON.stringify({ step_index: 0, type: 'USER_INPUT', created_at: '2026-12-17T02:55:00Z', content: 'Turno 1' }) + '\n',
      'utf8',
    );
    const r1 = runBootstrapPipeline({
      payload: { conversationId: 'conv-turns-1', workspacePaths: [projectAlpha], transcriptPath: tPath },
      config,
    });
    assert.equal(r1.ok, true);
    assert.match(r1.persistence.canonicalRelativePath, new RegExp(`^sessions\\/2026\\/12\\/16\\/2026-12-16_23-55-00_${config.projectIdentifier}_turno-1_conv-tur\\.md$`));

    // Replay idêntico -> UNCHANGED
    const replay = runBootstrapPipeline({
      payload: { conversationId: 'conv-turns-1', workspacePaths: [projectAlpha], transcriptPath: tPath },
      config,
    });
    assert.equal(replay.states.exportAttempt, 'UNCHANGED');

    // Turno 2 após a meia-noite (03:10 UTC = 00:10 BRT de 2026-12-17) -> MESMO caminho canônico!
    fs.appendFileSync(
      tPath,
      JSON.stringify({ step_index: 1, type: 'USER_INPUT', created_at: '2026-12-17T03:10:00Z', content: 'Turno 2' }) + '\n',
      'utf8',
    );
    const r2 = runBootstrapPipeline({
      payload: { conversationId: 'conv-turns-1', workspacePaths: [projectAlpha], transcriptPath: tPath },
      config,
    });
    assert.equal(r2.ok, true);
    assert.equal(r2.persistence.canonicalRelativePath, r1.persistence.canonicalRelativePath);
    const md = fs.readFileSync(r2.persistence.centralMdPath, 'utf8');
    assert.match(md, /Turno 1/);
    assert.match(md, /Turno 2/);
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

/**
 * Propriedade: EH-P15 (`latest.md` integral por interação humana direta) e exclusão de testes.
 */
test('EH-P15: latest.md holds full canonical content of most recent direct human interaction', () => {
  const { base, projectAlpha, sourceRoot, config } = makeSandbox();
  try {
    const l1 = path.join(sourceRoot, 'brain', 'conv-old', '.system_generated', 'logs');
    const l2 = path.join(sourceRoot, 'brain', 'conv-new', '.system_generated', 'logs');
    const l3 = path.join(sourceRoot, 'brain', 'conv-diag', '.system_generated', 'logs');
    fs.mkdirSync(l1, { recursive: true });
    fs.mkdirSync(l2, { recursive: true });
    fs.mkdirSync(l3, { recursive: true });

    const t1 = path.join(l1, 'transcript_full.jsonl');
    const t2 = path.join(l2, 'transcript_full.jsonl');
    const t3 = path.join(l3, 'transcript_full.jsonl');

    fs.writeFileSync(t1, JSON.stringify({ step_index: 0, type: 'USER_INPUT', created_at: '2026-12-17T01:00:00Z', content: 'Antiga' }) + '\n');
    fs.writeFileSync(t2, JSON.stringify({ step_index: 0, type: 'USER_INPUT', created_at: '2026-12-17T02:00:00Z', content: 'Real mais recente' }) + '\n');
    fs.writeFileSync(t3, JSON.stringify({ step_index: 0, type: 'USER_INPUT', created_at: '2026-12-17T04:00:00Z', content: 'Sessao diagnostico' }) + '\n');

    runBootstrapPipeline({ payload: { conversationId: 'conv-old', workspacePaths: [projectAlpha], transcriptPath: t1 }, config });
    const r2 = runBootstrapPipeline({ payload: { conversationId: 'conv-new', workspacePaths: [projectAlpha], transcriptPath: t2 }, config });
    // Sessão de teste excluída do latest não substitui conv-new
    runBootstrapPipeline({
      payload: { conversationId: 'conv-diag', workspacePaths: [projectAlpha], transcriptPath: t3 },
      config,
      excludeFromLatest: true,
    });
    // Atividade tardia em conv-old (sem interação humana direta mais recente) não sequestra latest
    fs.appendFileSync(
      t1,
      JSON.stringify({
        step_index: 1,
        type: 'ASYNC_NOTIFICATION',
        envelopeAuth: 'VERIFIED',
        taskId: 'sub-late',
        parentTaskId: 'conv-old',
        taskStatus: 'COMPLETED',
        created_at: '2026-12-17T05:00:00Z',
      }) + '\n',
    );
    runBootstrapPipeline({ payload: { conversationId: 'conv-old', workspacePaths: [projectAlpha], transcriptPath: t1 }, config });

    const latestCentral = fs.readFileSync(path.join(config.centralDir, 'latest.md'), 'utf8');
    const expectedNew = fs.readFileSync(r2.persistence.centralMdPath, 'utf8');
    assert.equal(latestCentral, expectedNew);
    assert.match(latestCentral, /Real mais recente/);
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

/**
 * Propriedade: proteção contra regressão (§39) — impede substituir coleta integral por fallback truncado.
 */
test('regression guard preserves integral export when subsequent run only sees truncated fallback', () => {
  const { base, projectAlpha, sourceRoot, config } = makeSandbox();
  try {
    const logs = path.join(sourceRoot, 'brain', 'conv-reg', '.system_generated', 'logs');
    fs.mkdirSync(logs, { recursive: true });
    const fullPath = path.join(logs, 'transcript_full.jsonl');
    const truncPath = path.join(logs, 'transcript.jsonl');

    fs.writeFileSync(fullPath, JSON.stringify({ step_index: 0, type: 'USER_INPUT', created_at: '2026-12-17T01:00:00Z', content: 'Full' }) + '\n');
    const r1 = runBootstrapPipeline({
      payload: { conversationId: 'conv-reg', workspacePaths: [projectAlpha], transcriptPath: fullPath },
      config,
    });
    assert.equal(r1.states.exportAttempt, 'WRITTEN');

    fs.rmSync(fullPath);
    fs.writeFileSync(truncPath, JSON.stringify({ step_index: 0, type: 'USER_INPUT', created_at: '2026-12-17T01:00:00Z', content: 'Trunc' }) + '\n');
    const r2 = runBootstrapPipeline({
      payload: { conversationId: 'conv-reg', workspacePaths: [projectAlpha], transcriptPath: truncPath },
      config,
    });
    assert.equal(r2.states.exportAttempt, 'PRESERVED_PREVIOUS');
    assert.match(fs.readFileSync(r1.persistence.centralMdPath, 'utf8'), /Full/);
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

/**
 * Propriedade: dry-run sem efeitos colaterais, locks com PID vivo vs morto, falha e reconciliação.
 */
test('dry-run writes nothing, lock respects live PID, and reconcileStorage repairs mirror failure', () => {
  const { base, projectAlpha, sourceRoot, config } = makeSandbox();
  try {
    const logs = path.join(sourceRoot, 'brain', 'conv-rec', '.system_generated', 'logs');
    fs.mkdirSync(logs, { recursive: true });
    const tPath = path.join(logs, 'transcript_full.jsonl');
    fs.writeFileSync(tPath, JSON.stringify({ step_index: 0, type: 'USER_INPUT', created_at: '2026-12-17T01:00:00Z', content: 'Dry' }) + '\n');

    const dry = runBootstrapPipeline({
      payload: { conversationId: 'conv-rec', workspacePaths: [projectAlpha], transcriptPath: tPath },
      config,
      dryRun: true,
    });
    assert.equal(dry.ok, true);
    assert.equal(fs.existsSync(config.centralDir), false);
    assert.equal(fs.existsSync(config.mirrorDir), false);
    assert.equal(fs.existsSync(config.stateDir), false);

    // Lock com PID vivo (process.pid) não pode ser removido mesmo com staleMs: 0
    const locksDir = path.join(config.stateDir, 'locks');
    fs.mkdirSync(locksDir, { recursive: true });
    fs.writeFileSync(
      path.join(locksDir, 'live-test.lock'),
      JSON.stringify({ pid: process.pid, token: 'abc', acquiredAt: 1 }),
      'utf8',
    );
    assert.throws(
      () => withLock(config.stateDir, 'live-test', () => {}, { staleMs: 0, maxWaitMs: 60 }),
      /LOCK_CONTENTION/,
    );
    fs.rmSync(path.join(locksDir, 'live-test.lock'));

    // Falha após gravação central -> reconcileStorage audita sem alterar e depois repara
    const failRun = runBootstrapPipeline({
      payload: { conversationId: 'conv-rec', workspacePaths: [projectAlpha], transcriptPath: tPath },
      config,
      faultInjection: { failAfterCentralWrite: true },
    });
    assert.equal(failRun.ok, false);

    // Grava normalmente e depois corrompe espelho
    const okRun = runBootstrapPipeline({
      payload: { conversationId: 'conv-rec', workspacePaths: [projectAlpha], transcriptPath: tPath },
      config,
    });
    assert.equal(okRun.ok, true);
    fs.writeFileSync(okRun.persistence.mirrorMdPath, 'corrupted', 'utf8');
    assert.equal(verifyBootstrapStorage({ config, checkCoverage: false }).ok, false);

    const audit = reconcileStorage({ config, apply: false });
    assert.ok(audit.findings.some((f) => f.startsWith('STALE_OR_MISSING_MIRROR:')));
    assert.deepEqual(audit.actions, []);

    const applied = reconcileStorage({ config, apply: true });
    assert.ok(applied.actions.some((a) => a.startsWith('RESYNCED_MIRROR:')));
    assert.equal(verifyBootstrapStorage({ config, checkCoverage: false }).ok, true);
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

/**
 * Propriedade: recuperação retroativa e reorganização não destrutiva de legado `projects/`.
 */
test('recoverConversations and reorganizeLegacyLayout migrate legacy projects/ safely', () => {
  const { base, projectAlpha, sourceRoot, config } = makeSandbox();
  try {
    const logs = path.join(sourceRoot, 'brain', 'conv-leg', '.system_generated', 'logs');
    fs.mkdirSync(logs, { recursive: true });
    fs.writeFileSync(
      path.join(logs, 'transcript_full.jsonl'),
      JSON.stringify({ step_index: 0, type: 'USER_INPUT', created_at: '2026-12-17T01:00:00Z', content: 'Legado' }) + '\n',
    );
    fs.writeFileSync(
      path.join(sourceRoot, 'history.jsonl'),
      JSON.stringify({ workspace: projectAlpha, conversationId: 'conv-leg', timestamp: 1797475454127 }) + '\n',
    );
    fs.mkdirSync(path.join(config.centralDir, 'projects', 'deadbeef', 'conversations', 'conv-leg'), { recursive: true });

    const plan = recoverConversations({ config, apply: false });
    assert.equal(plan.plan.length, 1);
    assert.equal(plan.plan[0].action, 'RECOVER_FROM_PROVIDER_SOURCE');

    const reorg = reorganizeLegacyLayout({ config, apply: true });
    assert.equal(reorg.ok, true);
    assert.equal(fs.existsSync(path.join(config.centralDir, 'projects')), false);
    assert.equal(verifyBootstrapStorage({ config, checkCoverage: true }).ok, true);
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});
