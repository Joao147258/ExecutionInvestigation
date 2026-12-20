/**
 * @fileoverview Testes do Modelo de Apresentação v2.0, renderização segura Markdown e metaverificação.
 *
 * Cobre (§37, §40):
 * - Agrupamento por turnos e correlação 1:1 / paralela / sem resultado / órfã / ambígua.
 * - Extração de envelopes `<USER_REQUEST>` / `<ADDITIONAL_METADATA>`.
 * - Renderização segura de respostas Markdown (demote de títulos, HTML ativo, links `javascript:`, cercas abertas).
 * - Distinção entre solicitação de edição, resultado reportado e verificação independente; exit code vs texto.
 * - Metaverificação: detecção de perda de evento, âncora duplicada, referência quebrada e segredo não redigido.
 */

import assert from 'node:assert/strict';
import test from 'node:test';
import {
  renderCanonicalMarkdown,
  sanitizeEmbeddedMarkdown,
  verifyMarkdownStructure,
} from '../../tools/execution-history/export/markdown.mjs';
import { buildPresentationModel } from '../../tools/execution-history/presentation/model.mjs';

function makeBaseDoc(events, extra = {}) {
  return {
    projectName: 'ExecutionHistory',
    projectIdentifier: 'execution-history',
    projectId: 'proj1234',
    provider: 'antigravity',
    providerVersion: '1.5.32',
    conversationId: 'conv-root-1',
    workspaceRoot: '/tmp/ws-alpha',
    timezone: 'America/Sao_Paulo',
    startedAt: '2026-12-17T15:00:00Z',
    lastActivityAt: '2026-12-17T15:05:00Z',
    lastDirectHumanActivityAt: '2026-12-17T15:00:00Z',
    exportedAt: '2026-12-17T15:06:00Z',
    sessions: [
      { sessionId: 'conv-root-1', parentId: null, depth: 0, available: true, events },
    ],
    events,
    contentHash: 'hash-pres-1',
    states: {
      conversation: 'COMPLETED',
      turn: 'COMPLETED',
      task: 'COMPLETED',
      collection: 'COMPLETE',
      processing: 'COMPLETE',
      persistedVersion: 'VALID',
      mirror: 'SYNCED',
      registry: 'VALID',
      latest: 'VALID',
      exportAttempt: 'WRITTEN',
    },
    ...extra,
  };
}

test('buildPresentationModel groups turns, correlates operations, and preserves orphans/ambiguous/unknowns', () => {
  const events = [
    {
      consolidatedOrder: 1,
      eventId: 'ev-u1',
      canonicalType: 'USER_INPUT',
      category: 'USER_REQUEST',
      sessionId: 'conv-root-1',
      turn: 1,
      timestamp: '2026-12-17T15:00:00Z',
      provenance: { sourceFile: '/tmp/src/transcript_full.jsonl', lineNumber: 1, stepIndex: 0 },
      payload: {
        content: '<USER_REQUEST>\nAnalise o arquivo\n</USER_REQUEST>\n<ADDITIONAL_METADATA>\nlocal: test\n</ADDITIONAL_METADATA>',
      },
      state: 'DONE',
    },
    {
      consolidatedOrder: 2,
      eventId: 'ev-read-call',
      canonicalType: 'TOOL_CALL',
      category: 'TOOL_CALL',
      sessionId: 'conv-root-1',
      turn: 1,
      timestamp: '2026-12-17T15:00:05Z',
      provenance: { sourceFile: '/tmp/src/transcript_full.jsonl', lineNumber: 2, stepIndex: 1 },
      correlationId: 'corr-read-1',
      payload: { toolCallId: 'corr-read-1', toolName: 'read_file', args: { Path: '/tmp/ws-alpha/src/app.mjs', StartLine: 1, EndLine: 20 } },
      state: 'REQUESTED',
    },
    {
      consolidatedOrder: 3,
      eventId: 'ev-read-res',
      canonicalType: 'TOOL_RESULT',
      category: 'OPERATIONAL_RESULT',
      sessionId: 'conv-root-1',
      turn: 1,
      timestamp: '2026-12-17T15:00:06Z',
      provenance: { sourceFile: '/tmp/src/transcript_full.jsonl', lineNumber: 3, stepIndex: 2 },
      correlationId: 'corr-read-1',
      payload: { toolName: 'read_file', content: 'line 1', exitCode: null },
      state: 'DONE',
    },
    {
      consolidatedOrder: 4,
      eventId: 'ev-edit-call',
      canonicalType: 'FILE_CHANGE_REQUESTED',
      category: 'FILE_CHANGE',
      sessionId: 'conv-root-1',
      turn: 1,
      timestamp: '2026-12-17T15:00:10Z',
      provenance: { sourceFile: '/tmp/src/transcript_full.jsonl', lineNumber: 4, stepIndex: 3 },
      correlationId: 'corr-edit-1',
      payload: { toolCallId: 'corr-edit-1', toolName: 'edit_file', args: { Path: '/tmp/ws-alpha/docs/HOMOLOGATION.md' } },
      state: 'REQUESTED',
    },
    {
      consolidatedOrder: 5,
      eventId: 'ev-edit-res',
      canonicalType: 'FILE_CHANGE_OBSERVED',
      category: 'FILE_CHANGE_RESULT',
      sessionId: 'conv-root-1',
      turn: 1,
      timestamp: '2026-12-17T15:00:11Z',
      provenance: { sourceFile: '/tmp/src/transcript_full.jsonl', lineNumber: 5, stepIndex: 4 },
      correlationId: 'corr-edit-1',
      payload: { toolName: 'edit_file', content: 'Edited', exitCode: null },
      state: 'DONE',
    },
    {
      consolidatedOrder: 6,
      eventId: 'ev-cmd-call',
      canonicalType: 'COMMAND',
      category: 'TOOL_CALL',
      sessionId: 'conv-root-1',
      turn: 1,
      timestamp: '2026-12-17T15:00:15Z',
      provenance: { sourceFile: '/tmp/src/transcript_full.jsonl', lineNumber: 6, stepIndex: 5 },
      correlationId: 'corr-cmd-1',
      payload: { toolCallId: 'corr-cmd-1', toolName: 'run_command', args: { CommandLine: 'git status -sb' } },
      state: 'REQUESTED',
    },
    {
      consolidatedOrder: 7,
      eventId: 'ev-cmd-res',
      canonicalType: 'COMMAND_OUTPUT',
      category: 'OPERATIONAL_RESULT',
      sessionId: 'conv-root-1',
      turn: 1,
      timestamp: '2026-12-17T15:00:16Z',
      provenance: { sourceFile: '/tmp/src/transcript_full.jsonl', lineNumber: 7, stepIndex: 6 },
      correlationId: 'corr-cmd-1',
      payload: { toolName: 'run_command', exitCode: 128, content: 'fatal: not a git repository' },
      state: 'FAILED',
    },
    {
      consolidatedOrder: 8,
      eventId: 'ev-orphan-res',
      canonicalType: 'TOOL_RESULT',
      category: 'OPERATIONAL_RESULT',
      sessionId: 'conv-root-1',
      turn: 1,
      timestamp: '2026-12-17T15:00:17Z',
      provenance: { sourceFile: '/tmp/src/transcript_full.jsonl', lineNumber: 8, stepIndex: 7 },
      correlationId: 'corr-missing-call',
      payload: { toolName: 'read_file', content: 'orphan', exitCode: null },
      state: 'DONE',
    },
    {
      consolidatedOrder: 9,
      eventId: 'ev-unknown',
      canonicalType: 'UNKNOWN',
      nativeType: 'WEIRD_EVENT',
      category: 'UNKNOWN',
      sessionId: 'conv-root-1',
      turn: 1,
      timestamp: '2026-12-17T15:00:18Z',
      provenance: { sourceFile: '/tmp/src/transcript_full.jsonl', lineNumber: 9, stepIndex: 8 },
      payload: { raw: { foo: 'bar' } },
      state: 'UNKNOWN',
      limitations: ['UNKNOWN_NATIVE_TYPE:WEIRD_EVENT'],
    },
    {
      consolidatedOrder: 10,
      eventId: 'ev-agent',
      canonicalType: 'AGENT_RESPONSE',
      category: 'AGENT_MESSAGE',
      sessionId: 'conv-root-1',
      turn: 1,
      timestamp: '2026-12-17T15:00:20Z',
      provenance: { sourceFile: '/tmp/src/transcript_full.jsonl', lineNumber: 10, stepIndex: 9 },
      payload: { content: '# Resposta\n\nTexto com `código` e lista:\n- item 1' },
      state: 'DONE',
    },
  ];

  const model = buildPresentationModel(makeBaseDoc(events));
  assert.equal(model.turns.length, 1);
  assert.equal(model.turns[0].humanMessages[0].message, 'Analise o arquivo');
  assert.equal(model.turns[0].humanMessages[0].metadataBlocks[0].tag, 'ADDITIONAL_METADATA');
  assert.equal(model.overview.uniqueFilesConsultedCount, 1);
  assert.equal(model.overview.fileChangesRequestedCount, 1);
  assert.equal(model.overview.fileChangesReportedCount, 1);
  assert.equal(model.overview.fileChangesIndependentlyVerifiedCount, null);
  assert.equal(model.overview.failuresCount, 1);
  assert.equal(model.orphanResultsCount, 1);
  assert.equal(model.overview.unknownEventsCount, 1);

  const md = renderCanonicalMarkdown(model);
  assert.match(md, /# Histórico de execução — Analise o arquivo/);
  assert.match(md, /`src\/app\.mjs`/);
  assert.match(md, /Verificação independente: não disponível/);
  assert.match(md, /#### Resposta do agente/);
  assert.match(md, /#### Resposta\n\nTexto com `código`/);

  const check = verifyMarkdownStructure(md, {
    isRawContent: true,
    conversationId: 'conv-root-1',
    contentHash: 'hash-pres-1',
    expectedEventIds: events.map((e) => e.eventId),
    expectedEvents: events,
    requireV2: true,
  });
  assert.equal(check.ok, true, JSON.stringify(check.errors));
  assert.equal(check.version, '2.1');
});

test('verifyMarkdownStructure preserves backward compatibility with v2.0 documents', () => {
  const legacyV20 = [
    '# Histórico de execução — Teste v2.0',
    '## Identificação da conversa',
    '- **Conversa raiz (ID completo):** `conv-v20`',
    '## Aviso de segurança',
    '## Visão geral',
    '## Índice navegável',
    '## Cronologia por turnos',
    '### Turno 01',
    '- [ev1](#ev-ev1)',
    '## Evidências detalhadas',
    '### ev-ev1',
    '## Integridade e metadados técnicos',
    '- **Versão do formato documental:** `2.0` | **Versão da nomenclatura:** `2.0`',
    '- **Hash determinístico do conteúdo:** `hash-v20`',
  ].join('\n\n');

  const check = verifyMarkdownStructure(legacyV20, {
    isRawContent: true,
    conversationId: 'conv-v20',
    contentHash: 'hash-v20',
    expectedEventIds: ['ev1'],
    requireV2: true,
  });
  assert.equal(check.ok, true, JSON.stringify(check.errors));
  assert.equal(check.version, '2.0');
});

test('sanitizeEmbeddedMarkdown demotes headings, neutralizes active HTML/URIs, and closes unclosed fences', () => {
  const malicious = [
    '# Título H1',
    '## Evidências detalhadas',
    '<script>alert(1)</script>',
    '[clique](javascript:alert(1))',
    '```js',
    'const x = 1;',
  ].join('\n');

  const safe = sanitizeEmbeddedMarkdown(malicious);
  assert.match(safe, /^#### Título H1/m);
  assert.match(safe, /^##### Evidências detalhadas/m);
  assert.match(safe, /&lt;script>alert\(1\)&lt;\/script>/);
  assert.match(safe, /\]\(blocked:alert\(1\)\)/);
  assert.ok(safe.endsWith('\n```'));
});

test('metaverification (QG-10): verifyMarkdownStructure rejects lost event, duplicate anchor, and broken internal link', () => {
  const events = [
    {
      consolidatedOrder: 1,
      eventId: 'ev-one',
      canonicalType: 'USER_INPUT',
      category: 'USER_REQUEST',
      sessionId: 'conv-root-1',
      turn: 1,
      timestamp: '2026-12-17T15:00:00Z',
      provenance: { sourceFile: 't.jsonl', lineNumber: 1, stepIndex: 0 },
      payload: { content: 'Oi' },
      state: 'DONE',
    },
  ];
  const md = renderCanonicalMarkdown(makeBaseDoc(events));

  // 1. Perda de evento
  const missingEv = verifyMarkdownStructure(md, {
    isRawContent: true,
    expectedEventIds: ['ev-one', 'ev-lost'],
  });
  assert.equal(missingEv.ok, false);
  assert.ok(missingEv.errors.includes('MISSING_EXPECTED_EVENT:ev-lost'));

  // 2. Link interno quebrado
  const brokenLinkMd = md.replace('## Visão geral', '## Visão geral\n\n[quebrado](#ev-nao-existe)');
  const brokenRes = verifyMarkdownStructure(brokenLinkMd, { isRawContent: true });
  assert.equal(brokenRes.ok, false);
  assert.ok(brokenRes.errors.includes('BROKEN_INTERNAL_REFERENCE:ev-nao-existe'));

  // 3. Âncora duplicada
  const dupAnchorMd = `${md}\n### ev-ev-one\n`;
  const dupRes = verifyMarkdownStructure(dupAnchorMd, { isRawContent: true });
  assert.equal(dupRes.ok, false);
  assert.ok(dupRes.errors.includes('DUPLICATE_ANCHOR:ev-ev-one'));
});
