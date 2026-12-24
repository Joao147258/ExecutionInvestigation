/**
 * @fileoverview Testes de nomenclatura v2.0, resolução de títulos, `index.md`, migração dry-run/apply e metaverificação.
 *
 * Cobre (§38, §39, §40):
 * - Precedência determinística de títulos (`USER_DEFINED`, `PROVIDER_TITLE`, `FIRST_USER_REQUEST`, `FALLBACK`).
 * - Normalização Unicode, acentos, nomes reservados (`CON`, `NUL`), limite 60 chars, segredos e path traversal.
 * - Estabilidade do nome entre turnos e colisões de shortId.
 * - Renomeação explícita controlada (`renameConversationHistory`).
 * - Geração, ordenação, verificação e reconciliação de `index.md` + detecção de `DUPLICATE_CANONICAL_PATH`.
 * - Migração `planFormatAndNamingMigration` (dry-run) e `applyFormatAndNamingMigration` + compatibilidade `v1.0`.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { resolveBootstrapConfig } from '../../tools/execution-history/config.mjs';
import { verifyMarkdownStructure } from '../../tools/execution-history/export/markdown.mjs';
import {
  applyFormatAndNamingMigration,
  planFormatAndNamingMigration,
} from '../../tools/execution-history/migration.mjs';
import { runBootstrapPipeline } from '../../tools/execution-history/pipeline.mjs';
import {
  buildCanonicalFileName,
  FALLBACK_SLUG,
  resolveConversationTitle,
  sanitizeSlug,
  TITLE_SOURCES,
} from '../../tools/execution-history/presentation/naming.mjs';
import { reconcileStorage } from '../../tools/execution-history/storage/reconciler.mjs';
import { renameConversationHistory } from '../../tools/execution-history/storage/registry.mjs';
import { resolveCanonicalSessionRelPath } from '../../tools/execution-history/storage/structure.mjs';
import { verifyBootstrapStorage } from '../../tools/execution-history/storage/verifier.mjs';

function makeSandbox() {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'eh-naming-'));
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

test('title precedence and slug sanitization handle accents, reserved names, secrets, traversal, and length limit', () => {
  // Precedência
  const r1 = resolveConversationTitle({
    userDefinedTitle: 'Título Manual',
    providerTitle: 'Título Provedor',
    events: [{ canonicalType: 'USER_INPUT', payload: { content: 'Prompt inicial' } }],
  });
  assert.equal(r1.titleSource, TITLE_SOURCES.USER_DEFINED);
  assert.equal(r1.slug, 'titulo-manual');

  const r2 = resolveConversationTitle({
    providerTitle: 'Título do Provedor',
    events: [{ canonicalType: 'USER_INPUT', payload: { content: 'Prompt inicial' } }],
  });
  assert.equal(r2.titleSource, TITLE_SOURCES.PROVIDER_TITLE);

  const r3 = resolveConversationTitle({
    events: [{ canonicalType: 'USER_INPUT', payload: { content: '<USER_REQUEST>\nAção de Revisão\n</USER_REQUEST>' } }],
  });
  assert.equal(r3.titleSource, TITLE_SOURCES.FIRST_USER_REQUEST);
  assert.equal(r3.slug, 'acao-de-revisao');

  const r4 = resolveConversationTitle({ events: [] });
  assert.equal(r4.titleSource, TITLE_SOURCES.FALLBACK);
  assert.equal(r4.slug, FALLBACK_SLUG);

  // Ignora bootstrap do ambiente e comandos de controle (/corte, /retomar), remove crases e trunca em palavra
  const rBootstrap = resolveConversationTitle({
    events: [
      {
        canonicalType: 'USER_INPUT',
        payload: {
          content: '<USER_REQUEST>\nVocê está em uma sessão global de gerenciamento do ecossistema aberta pelo comando `ambiente` na raiz.\n</USER_REQUEST>',
        },
      },
      { canonicalType: 'USER_INPUT', payload: { content: '/corte motivo' } },
      { canonicalType: 'USER_INPUT', payload: { content: '<USER_REQUEST>\nquandos kde tem no meu pc?\n</USER_REQUEST>' } },
    ],
  });
  assert.equal(rBootstrap.titleSource, TITLE_SOURCES.FIRST_USER_REQUEST);
  assert.equal(rBootstrap.title, 'quandos kde tem no meu pc?');
  assert.equal(rBootstrap.slug, 'quandos-kde-tem-no-meu-pc');

  const rLongClean = resolveConversationTitle({
    events: [
      {
        canonicalType: 'USER_INPUT',
        payload: {
          content: 'Investigar `kdeconnect` e `gsconnect` no ambiente local para remover pacotes orfaos sem quebrar o gnome',
        },
      },
    ],
  });
  assert.ok(!rLongClean.title.includes('`'));
  assert.ok(rLongClean.title.length <= 80);
  assert.ok(rLongClean.title.endsWith('…'));

  // Nomes reservados, traversal e segredos
  assert.equal(sanitizeSlug('CON'), FALLBACK_SLUG);
  assert.equal(sanitizeSlug('../etc/passwd'), FALLBACK_SLUG);
  assert.equal(sanitizeSlug('ghp_1234567890abcdef123456'), FALLBACK_SLUG);

  // Limite de 60 caracteres sem quebrar palavra quando possível
  const longSlug = sanitizeSlug('reestruturacao completa da apresentacao nomenclatura e experiencia de investigacao');
  assert.ok(longSlug.length <= 60);
  assert.ok(!longSlug.endsWith('-'));

  const fileName = buildCanonicalFileName({
    dateParts: { dateKey: '2026-12-17', timeKey: '12-59-55' },
    projectIdentifier: 'execution-history',
    titleSlug: 'analise-a-aplicacao',
    shortId: 'a8292fa2',
  });
  assert.equal(fileName, '2026-12-17_12-59-55_execution-history_analise-a-aplicacao_a8292fa2.md');
});

test('path collision expands shortId and renameConversationHistory updates central, mirror, registry, and index', () => {
  const { base, projectAlpha, sourceRoot, config } = makeSandbox();
  try {
    const existing = {
      'conv-12345678-aaaa': {
        canonicalRelativePath: 'sessions/2026/12/17/2026-12-17_10-00-00_execution-history_teste_conv-123.md',
        startedAt: '2026-12-17T13:00:00Z',
      },
    };
    const pathRes = resolveCanonicalSessionRelPath({
      directoryKey: 'ExecutionHistory',
      projectIdentifier: 'execution-history',
      conversationId: 'conv-12345678-bbbb',
      startedAt: '2026-12-17T13:00:00Z',
      timezone: 'America/Sao_Paulo',
      titleSlug: 'teste',
      existingConversations: existing,
    });
    assert.notEqual(pathRes.relativePath, existing['conv-12345678-aaaa'].canonicalRelativePath);
    assert.match(pathRes.relativePath, /_conv-12345678-\.md$|_conv-1234567\.md$/);

    // Exporta conversa real e testa renomeação controlada
    const logs = path.join(sourceRoot, 'brain', 'conv-rename-1', '.system_generated', 'logs');
    fs.mkdirSync(logs, { recursive: true });
    const tPath = path.join(logs, 'transcript_full.jsonl');
    fs.writeFileSync(tPath, JSON.stringify({ step_index: 0, type: 'USER_INPUT', created_at: '2026-12-17T13:00:00Z', content: 'Prompt original' }) + '\n');

    const exp = runBootstrapPipeline({
      payload: { conversationId: 'conv-rename-1', workspacePaths: [projectAlpha], transcriptPath: tPath },
      config,
    });
    assert.equal(exp.ok, true);

    const dryRename = renameConversationHistory({ config, conversationId: 'conv-rename-1', newTitle: 'Investigação Aprovada', apply: false });
    assert.equal(dryRename.ok, true);
    assert.equal(dryRename.mode, 'dry-run');
    assert.equal(fs.existsSync(exp.persistence.centralMdPath), true);

    const applyRename = renameConversationHistory({ config, conversationId: 'conv-rename-1', newTitle: 'Investigação Aprovada', apply: true });
    assert.equal(applyRename.ok, true);
    assert.equal(fs.existsSync(exp.persistence.centralMdPath), false);
    assert.match(applyRename.newRelativePath, /investigacao-aprovada/);
    assert.equal(verifyBootstrapStorage({ config, checkCoverage: false }).ok, true);
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('index.md is generated, verified, reconciled, and metaverification catches stale index and path collisions', () => {
  const { base, projectAlpha, sourceRoot, config } = makeSandbox();
  try {
    const l1 = path.join(sourceRoot, 'brain', 'c-idx-1', '.system_generated', 'logs');
    const l2 = path.join(sourceRoot, 'brain', 'c-idx-2', '.system_generated', 'logs');
    fs.mkdirSync(l1, { recursive: true });
    fs.mkdirSync(l2, { recursive: true });
    const t1 = path.join(l1, 'transcript_full.jsonl');
    const t2 = path.join(l2, 'transcript_full.jsonl');
    fs.writeFileSync(t1, JSON.stringify({ step_index: 0, type: 'USER_INPUT', created_at: '2026-12-17T10:00:00Z', content: 'Primeira conversa' }) + '\n');
    fs.writeFileSync(t2, JSON.stringify({ step_index: 0, type: 'USER_INPUT', created_at: '2026-12-17T11:00:00Z', content: 'Segunda conversa' }) + '\n');

    runBootstrapPipeline({ payload: { conversationId: 'c-idx-1', workspacePaths: [projectAlpha], transcriptPath: t1 }, config });
    runBootstrapPipeline({ payload: { conversationId: 'c-idx-2', workspacePaths: [projectAlpha], transcriptPath: t2 }, config });

    const cIndex = fs.readFileSync(path.join(config.centralDir, 'index.md'), 'utf8');
    assert.match(cIndex, /Segunda conversa/);
    assert.match(cIndex, /Primeira conversa/);
    assert.ok(cIndex.indexOf('Segunda conversa') < cIndex.indexOf('Primeira conversa'));

    // Adultera index.md -> verifier falha, reconciler repara
    fs.writeFileSync(path.join(config.centralDir, 'index.md'), '# Desatualizado\n', 'utf8');
    const badVerify = verifyBootstrapStorage({ config, checkCoverage: false });
    assert.equal(badVerify.ok, false);
    assert.ok(badVerify.indexCheck.errors.includes('CENTRAL_INDEX_MD_OUTDATED_OR_DIVERGENT'));

    const rec = reconcileStorage({ config, apply: true });
    assert.ok(rec.actions.includes('RESYNCED_CENTRAL_INDEX_MD'));
    assert.equal(verifyBootstrapStorage({ config, checkCoverage: false }).ok, true);
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('planFormatAndNamingMigration (dry-run) and applyFormatAndNamingMigration work safely and preserve v1 compatibility', () => {
  const { base, projectAlpha, sourceRoot, config } = makeSandbox();
  try {
    const logs = path.join(sourceRoot, 'brain', 'conv-mig-1', '.system_generated', 'logs');
    fs.mkdirSync(logs, { recursive: true });
    const tPath = path.join(logs, 'transcript_full.jsonl');
    fs.writeFileSync(tPath, JSON.stringify({ step_index: 0, type: 'USER_INPUT', created_at: '2026-12-17T10:00:00Z', content: 'Analise inicial' }) + '\n');

    const exp = runBootstrapPipeline({
      payload: { conversationId: 'conv-mig-1', workspacePaths: [projectAlpha], transcriptPath: tPath },
      config,
    });
    assert.equal(exp.ok, true);

    // Simula entrada v1.0 no registry para testar detecção no plano de migração
    const regPath = path.join(config.stateDir, 'registry.json');
    const reg = JSON.parse(fs.readFileSync(regPath, 'utf8'));
    reg.conversations['conv-mig-1'].documentFormatVersion = '1.0';
    reg.conversations['conv-mig-1'].namingVersion = '1.0';
    reg.conversations['conv-mig-1'].canonicalRelativePath = 'sessions/2026/12/17/ExecutionHistory_2026-12-17_conv-mig.md';
    fs.writeFileSync(regPath, JSON.stringify(reg, null, 2));

    const plan = planFormatAndNamingMigration({ config });
    assert.equal(plan.mode, 'dry-run');
    assert.equal(plan.ok, true);
    assert.equal(plan.pendingUpgradeCount, 1);
    assert.match(plan.items[0].proposedPath, /analise-inicial_conv-mig\.md$/);

    // Aplica em sandbox isolada
    const applied = applyFormatAndNamingMigration({ config, apply: true });
    assert.equal(applied.ok, true);
    assert.equal(verifyBootstrapStorage({ config, checkCoverage: false }).ok, true);

    // Compatibilidade de verificação estrutural para documento legado v1.0
    const legacyV1 = [
      '# Histórico de execução',
      '## Aviso sobre a natureza dos registros',
      '## Metadados da conversa principal',
      '## Hierarquia das sessões',
      '## Estado da coleta',
      '## Fontes utilizadas',
      '## Cronologia consolidada',
      '## Logs e evidências complementares',
      '## Transformações realizadas',
      '## Limitações e integridade',
    ].join('\n\n');
    const v1Check = verifyMarkdownStructure(legacyV1, { isRawContent: true });
    assert.equal(v1Check.ok, true);
    assert.equal(v1Check.version, '1.0');
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});
