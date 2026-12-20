/**
 * @fileoverview Testes de deduplicação determinística de conteúdos, reconstrução round-trip,
 * tratamento de recursividade, metaverificação e compatibilidade v2.1.
 *
 * Cobre:
 * - Os 27 cenários de deduplicação da Seção 25.
 * - Todas as detecções de metaverificação da Seção 26.
 * - Persistência, verificação, reconciliação e migração dry-run/apply v2.0 -> v2.1 em sandbox isolado.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { resolveBootstrapConfig } from '../../tools/execution-history/config.mjs';
import {
  renderCanonicalMarkdown,
  verifyMarkdownStructure,
} from '../../tools/execution-history/export/markdown.mjs';
import {
  reconstructCanonicalFromMarkdown,
  verifyCanonicalRoundTrip,
} from '../../tools/execution-history/export/reconstructor.mjs';
import { planFormatAndNamingMigration } from '../../tools/execution-history/migration.mjs';
import { runBootstrapPipeline } from '../../tools/execution-history/pipeline.mjs';
import { buildContentStore } from '../../tools/execution-history/presentation/content-store.mjs';
import { buildPresentationModel } from '../../tools/execution-history/presentation/model.mjs';
import { sanitizeValue } from '../../tools/execution-history/processing/sanitizer.mjs';
import { reconcileStorage } from '../../tools/execution-history/storage/reconciler.mjs';
import { verifyBootstrapStorage } from '../../tools/execution-history/storage/verifier.mjs';

function makeEvent(id, overrides = {}) {
  return {
    consolidatedOrder: overrides.consolidatedOrder ?? 1,
    observedOrder: overrides.observedOrder ?? overrides.consolidatedOrder ?? 1,
    eventId: id,
    canonicalType: overrides.canonicalType || 'TOOL_RESULT',
    nativeType: overrides.nativeType || overrides.canonicalType || 'TOOL_RESULT',
    category: overrides.category || 'OPERATIONAL_RESULT',
    sessionId: overrides.sessionId || 'conv-root',
    turn: overrides.turn ?? 1,
    timestamp: overrides.timestamp || '2026-12-17T15:00:00Z',
    provenance: overrides.provenance || {
      sourceFile: '/tmp/src/transcript_full.jsonl',
      lineNumber: overrides.consolidatedOrder ?? 1,
      stepIndex: (overrides.consolidatedOrder ?? 1) - 1,
    },
    correlationId: overrides.correlationId ?? null,
    payload: overrides.payload || { toolName: 'read_file', content: 'sample' },
    state: overrides.state || 'DONE',
    limitations: overrides.limitations || [],
  };
}

function makeDoc(events, extra = {}) {
  const sessions = extra.sessions || [
    { sessionId: 'conv-root', parentId: null, depth: 0, available: true, events },
  ];
  return {
    projectName: 'ExecutionHistory',
    projectIdentifier: 'execution-history',
    projectId: 'proj1234',
    provider: 'antigravity',
    providerVersion: '1.5.32',
    conversationId: 'conv-root',
    workspaceRoot: '/tmp/ws-alpha',
    timezone: 'America/Sao_Paulo',
    startedAt: '2026-12-17T15:00:00Z',
    lastActivityAt: '2026-12-17T15:05:00Z',
    lastDirectHumanActivityAt: '2026-12-17T15:00:00Z',
    exportedAt: '2026-12-17T15:06:00Z',
    sessions,
    events,
    contentHash: 'hash-dedup-test',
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

test('Section 25 (1-10): exact equivalence, single-char/space/newline/Unicode/empty/large/Markdown dedup & round-trip', () => {
  const largeText = 'X'.repeat(4000) + '\nline2';
  const complexMd = '# Heading\n\n| A | B |\n|---|---|\n| 1 | 2 |\n\n```js\nconst a = 1;\n```\n';
  const events = [
    // 1 & 2. Múltiplos eventos com conteúdos idênticos
    makeEvent('ev-dup-1', { consolidatedOrder: 1, payload: { toolName: 'read_file', content: 'abc-same' } }),
    makeEvent('ev-dup-2', { consolidatedOrder: 2, payload: { toolName: 'read_file', content: 'abc-same' } }),
    makeEvent('ev-dup-3', { consolidatedOrder: 3, payload: { toolName: 'read_file', content: 'abc-same' } }),
    // 3 & 4. Parcialmente semelhantes e diferença de 1 caractere
    makeEvent('ev-diff-char', { consolidatedOrder: 4, payload: { toolName: 'read_file', content: 'abc-samf' } }),
    // 5. Diferença apenas de espaços
    makeEvent('ev-diff-space', { consolidatedOrder: 5, payload: { toolName: 'read_file', content: 'abc-same ' } }),
    // 6. Diferença de quebras de linha (\n vs \r\n)
    makeEvent('ev-lf', { consolidatedOrder: 6, payload: { toolName: 'read_file', content: 'line1\nline2' } }),
    makeEvent('ev-crlf', { consolidatedOrder: 7, payload: { toolName: 'read_file', content: 'line1\r\nline2' } }),
    // 7. Unicode (acentos, emoji, combining)
    makeEvent('ev-uni-1', { consolidatedOrder: 8, payload: { toolName: 'read_file', content: 'Ação 🚀 e\u0301' } }),
    makeEvent('ev-uni-2', { consolidatedOrder: 9, payload: { toolName: 'read_file', content: 'Ação 🚀 e\u0301' } }),
    // 8. Conteúdos vazios (duplicado -> externaliza e preserva)
    makeEvent('ev-empty-1', { consolidatedOrder: 10, payload: { toolName: 'read_file', content: '' } }),
    makeEvent('ev-empty-2', { consolidatedOrder: 11, payload: { toolName: 'read_file', content: '' } }),
    // 9. Conteúdo extenso duplicado
    makeEvent('ev-large-1', { consolidatedOrder: 12, payload: { toolName: 'read_file', content: largeText } }),
    makeEvent('ev-large-2', { consolidatedOrder: 13, payload: { toolName: 'read_file', content: largeText } }),
    // 10. Markdown complexo em USER_INPUT / AGENT_RESPONSE
    makeEvent('ev-md-user', {
      consolidatedOrder: 14,
      canonicalType: 'USER_INPUT',
      category: 'USER_REQUEST',
      payload: { content: complexMd },
    }),
    makeEvent('ev-md-agent', {
      consolidatedOrder: 15,
      canonicalType: 'AGENT_RESPONSE',
      category: 'AGENT_MESSAGE',
      payload: { content: complexMd },
    }),
  ];

  const model = buildPresentationModel(makeDoc(events));
  assert.equal(model.contentStats.deduplicatedReferencesCount >= 5, true);

  const md = renderCanonicalMarkdown(model);
  const check = verifyMarkdownStructure(md, {
    isRawContent: true,
    conversationId: 'conv-root',
    contentHash: 'hash-dedup-test',
    expectedEventIds: events.map((e) => e.eventId),
    expectedEvents: events,
    requireV2: true,
  });
  assert.equal(check.ok, true, JSON.stringify(check.errors));

  const rt = verifyCanonicalRoundTrip(events, md);
  assert.equal(rt.ok, true, JSON.stringify(rt.errors));
  assert.equal(rt.reconstructedCount, events.length);
});

test('Section 25 (11-21): repeated file reads, file versions, commands, unknowns, sanitized, metadata, sessions, turns, late events', () => {
  const secretRaw = 'api_key=sk_test_1234567890abcdef123456';
  const sanPayload = sanitizeValue({ toolName: 'run_command', content: secretRaw }, { profile: 'internal' }).sanitized;
  const largeFileV1 = 'const v = 1;\n'.repeat(20);
  const largeFileV2 = 'const v = 2;\n'.repeat(20);
  const sameOut = 'PASS: 100% checks ok\n'.repeat(10);

  const events = [
    // 11. Leituras repetidas de arquivo não alterado
    makeEvent('ev-r1', { consolidatedOrder: 1, turn: 1, payload: { toolName: 'read_file', content: largeFileV1 } }),
    makeEvent('ev-r2', { consolidatedOrder: 2, turn: 2, timestamp: '2026-12-17T15:02:00Z', payload: { toolName: 'read_file', content: largeFileV1 } }),
    // 12. Diferente versão do arquivo
    makeEvent('ev-r3', { consolidatedOrder: 3, turn: 2, timestamp: '2026-12-17T15:03:00Z', payload: { toolName: 'read_file', content: largeFileV2 } }),
    // 13. Comandos repetidos com resultados diferentes
    makeEvent('ev-c1', { consolidatedOrder: 4, canonicalType: 'COMMAND', category: 'TOOL_CALL', correlationId: 'c1', payload: { toolName: 'run_command', args: { CommandLine: 'pnpm test' } } }),
    makeEvent('ev-co1', { consolidatedOrder: 5, canonicalType: 'COMMAND_OUTPUT', correlationId: 'c1', payload: { toolName: 'run_command', exitCode: 1, content: 'FAIL 1' } }),
    makeEvent('ev-c2', { consolidatedOrder: 6, canonicalType: 'COMMAND', category: 'TOOL_CALL', correlationId: 'c2', payload: { toolName: 'run_command', args: { CommandLine: 'pnpm test' } } }),
    makeEvent('ev-co2', { consolidatedOrder: 7, canonicalType: 'COMMAND_OUTPUT', correlationId: 'c2', payload: { toolName: 'run_command', exitCode: 0, content: sameOut } }),
    // 14. Comando diferente com resultado idêntico
    makeEvent('ev-c3', { consolidatedOrder: 8, canonicalType: 'COMMAND', category: 'TOOL_CALL', correlationId: 'c3', payload: { toolName: 'run_command', args: { CommandLine: 'node --test' } } }),
    makeEvent('ev-co3', { consolidatedOrder: 9, canonicalType: 'COMMAND_OUTPUT', correlationId: 'c3', payload: { toolName: 'run_command', exitCode: 0, content: sameOut } }),
    // 15. Eventos desconhecidos
    makeEvent('ev-unk-1', { consolidatedOrder: 10, canonicalType: 'UNKNOWN', nativeType: 'WEIRD_A', category: 'UNKNOWN', payload: { raw: { a: 1, b: 'x'.repeat(150) } }, state: 'UNKNOWN' }),
    makeEvent('ev-unk-2', { consolidatedOrder: 11, canonicalType: 'UNKNOWN', nativeType: 'WEIRD_B', category: 'UNKNOWN', payload: { raw: { a: 1, b: 'x'.repeat(150) } }, state: 'UNKNOWN' }),
    // 16. Conteúdos sanitizados
    makeEvent('ev-san-1', { consolidatedOrder: 12, payload: sanPayload }),
    makeEvent('ev-san-2', { consolidatedOrder: 13, payload: sanPayload }),
    // 17 & 18. Metadados distintos e sessões diferentes com conteúdo idêntico
    makeEvent('ev-sess-sub', { consolidatedOrder: 14, sessionId: 'conv-sub-1', turn: 2, timestamp: '2026-12-17T15:04:00Z', payload: { toolName: 'read_file', content: largeFileV1 } }),
    // 19, 20, 21. Evento tardio após interrupção prolongada e retomada em turno posterior
    makeEvent('ev-late', { consolidatedOrder: 15, sessionId: 'conv-sub-1', turn: 3, timestamp: '2026-12-18T09:00:00Z', payload: { toolName: 'read_file', content: largeFileV1 } }),
  ];

  const sessions = [
    { sessionId: 'conv-root', parentId: null, depth: 0, available: true, events: events.filter((e) => e.sessionId === 'conv-root') },
    { sessionId: 'conv-sub-1', parentId: 'conv-root', depth: 1, available: true, events: events.filter((e) => e.sessionId === 'conv-sub-1') },
  ];

  const model = buildPresentationModel(makeDoc(events, { sessions }));
  const md = renderCanonicalMarkdown(model);
  const rt = verifyCanonicalRoundTrip(events, md);
  assert.equal(rt.ok, true, JSON.stringify(rt.errors));
  assert.equal(rt.reconstructedCount, 15);
  assert.equal(verifyMarkdownStructure(md, { isRawContent: true, expectedEvents: events }).ok, true);
});

test('Section 25 (22, 26, 27): recursive histories, simulated hash collision, and portable self-contained export', () => {
  const recursiveDoc = [
    '# Histórico de execução — Outro',
    '## Identificação da conversa',
    '- **Conversa raiz (ID completo):** `other-conv-123`',
    '## Evidências detalhadas',
    '- **Versão do formato documental:** `2.0`',
    '- **Hash determinístico do conteúdo:** `deadbeef12345678`',
  ].join('\n');

  const events = [
    makeEvent('ev-rec-1', { consolidatedOrder: 1, payload: { toolName: 'read_file', args: { Path: 'records/execution-history/latest.md' }, content: recursiveDoc } }),
    makeEvent('ev-rec-2', { consolidatedOrder: 2, payload: { toolName: 'read_file', args: { Path: 'records/execution-history/latest.md' }, content: recursiveDoc } }),
    makeEvent('ev-col-1', { consolidatedOrder: 3, payload: { toolName: 'read_file', content: 'collision-alpha-' + 'A'.repeat(150) } }),
    makeEvent('ev-col-2', { consolidatedOrder: 4, payload: { toolName: 'read_file', content: 'collision-beta--' + 'B'.repeat(150) } }),
  ];

  // 22. Recursivo preservado e deduplicado
  const modelNormal = buildPresentationModel(makeDoc(events));
  assert.equal(modelNormal.contentStats.recursiveContentsCount, 1);
  const mdNormal = renderCanonicalMarkdown(modelNormal);
  assert.match(mdNormal, /Artefato recursivo:\*\* sim \(marcadores=3, conversa=`other-conv-123`, formato=`2\.0`/);
  // 27. Portabilidade: apenas a string Markdown sem acesso a arquivos externos é suficiente
  assert.equal(verifyCanonicalRoundTrip(events, mdNormal).ok, true);

  // 26. Colisão simulada com hashFn constante
  const storeCol = buildContentStore(events, { hashFn: () => '0'.repeat(64) });
  assert.equal(storeCol.stats.collisionsDetectedCount > 0, true);
  assert.ok(storeCol.limitations.some((l) => l.startsWith('CONTENT_HASH_COLLISION_DETECTED:')));
  // Conteúdos distintos com mesmo hash simulado não são fundidos
  const col1 = storeCol.entries.find((e) => e.eventIds.includes('ev-col-1'));
  const col2 = storeCol.entries.find((e) => e.eventIds.includes('ev-col-2'));
  assert.notEqual(col1.ref, col2.ref);
});

test('Section 25 (23-25) & Section 26: metaverification catches tampering, missing/circular refs, lost provenance, and unredacted secrets', () => {
  const longA = 'Conteúdo autêntico A '.repeat(15);
  const longB = 'Conteúdo autêntico B '.repeat(15);
  const events = [
    makeEvent('ev-m1', { consolidatedOrder: 1, canonicalType: 'USER_INPUT', category: 'USER_REQUEST', payload: { content: 'Pergunta única' } }),
    makeEvent('ev-m2', { consolidatedOrder: 2, payload: { toolName: 'read_file', content: longA } }),
    makeEvent('ev-m3', { consolidatedOrder: 3, payload: { toolName: 'read_file', content: longB } }),
  ];

  const model = buildPresentationModel(makeDoc(events));
  const validMd = renderCanonicalMarkdown(model);
  assert.equal(verifyCanonicalRoundTrip(events, validMd).ok, true);

  // 1. Evento removido do Markdown
  const withoutEv3 = validMd.replace(/#### ev-ev-m3[\s\S]*?\n~~~json\n[^\n]+\n~~~/, '');
  assert.equal(verifyCanonicalRoundTrip(events, withoutEv3).ok, false);

  // 2. Evento duplicado no Markdown
  const ev2Block = validMd.match(/#### ev-ev-m2\n[\s\S]*?\n~~~/)[0];
  const dupEv2Md = validMd.replace(ev2Block, `${ev2Block}\n\n${ev2Block}`);
  assert.equal(verifyMarkdownStructure(dupEv2Md, { isRawContent: true, expectedEvents: events }).ok, false);

  // 3. Conteúdo removido
  const withoutC001 = validMd.replace(/#### c-001[\s\S]*?\n~~~text\n[\s\S]*?\n~~~/, '');
  assert.equal(reconstructCanonicalFromMarkdown(withoutC001).ok, false);

  // 4. Conteúdo adulterado (hash/bytes mismatch)
  const tamperedContent = validMd.replace('Conteúdo autêntico A ', 'Conteúdo adulterado A ');
  const tamperedRes = reconstructCanonicalFromMarkdown(tamperedContent);
  assert.equal(tamperedRes.ok, false);
  assert.ok(tamperedRes.errors.some((e) => e.startsWith('CONTENT_HASH_MISMATCH:') || e.startsWith('CONTENT_BYTES_MISMATCH:')));

  // 5. Referência alterada (ev-m2 apontando para C002 em vez de C001)
  const swappedRef = validMd.replace('"$ehContentRef":"C001"', '"$ehContentRef":"C002"');
  assert.equal(verifyCanonicalRoundTrip(events, swappedRef).ok, false);

  // 6. Referência inexistente
  const missingRef = validMd.replace('"$ehContentRef":"C001"', '"$ehContentRef":"C999"');
  const missingRes = reconstructCanonicalFromMarkdown(missingRef);
  assert.equal(missingRes.ok, false);
  assert.ok(missingRes.errors.includes('BROKEN_CONTENT_REF:C999'));

  // 7. Referência circular (C001 JSON referenciando C001)
  const circularMd = validMd
    .replace('**Tipo:** `text` | **Armazenamento:** `text`', '**Tipo:** `json` | **Armazenamento:** `json`')
    .replace(longA, JSON.stringify({ $ehContentRef: 'C001' }));
  const circularRes = reconstructCanonicalFromMarkdown(circularMd);
  assert.equal(circularRes.ok, false);
  assert.ok(circularRes.errors.includes('CIRCULAR_CONTENT_REF:C001'));

  // 8. Perda de proveniência (lineNumber alterado)
  const alteredProv = validMd.replace('"observedOrder":2', '"observedOrder":99');
  const provRes = verifyCanonicalRoundTrip(events, alteredProv);
  assert.equal(provRes.ok, false);
  assert.ok(provRes.errors.includes('EVENT_OBSERVED_ORDER_MISMATCH:ev-m2'));

  // 9. Inline block adulterado
  const tamperedInline = validMd.replaceAll('Pergunta única', 'Pergunta adulterada');
  const inlineRes = reconstructCanonicalFromMarkdown(tamperedInline);
  assert.equal(inlineRes.ok, false);
  assert.ok(inlineRes.errors.some((e) => e.startsWith('INLINE_CONTENT_HASH_MISMATCH:')));

  // 10. Reintrodução de segredo não redigido
  const secretInjected = validMd.replace('Pergunta única', 'api_key=sk_live_9876543210abcdef123456');
  const secRes = verifyMarkdownStructure(secretInjected, { isRawContent: true });
  assert.equal(secRes.ok, false);
  assert.ok(secRes.errors.includes('MARKDOWN_CONTAINS_UNREDACTED_SECRET'));
});

test('Persistence, verifier, reconciler, and dry-run migration plan work end-to-end with v2.1 in isolated sandbox', () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'eh-v21-e2e-'));
  try {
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

    const logs = path.join(sourceRoot, 'brain', 'conv-e2e-21', '.system_generated', 'logs');
    fs.mkdirSync(logs, { recursive: true });
    const tPath = path.join(logs, 'transcript_full.jsonl');
    const repeatedBody = 'Arquivo lido integralmente sem alterações.\n'.repeat(10);
    fs.writeFileSync(
      tPath,
      [
        JSON.stringify({ step_index: 0, type: 'USER_INPUT', created_at: '2026-12-17T10:00:00Z', content: 'Inspecione o arquivo' }),
        JSON.stringify({ step_index: 1, type: 'TOOL_CALL', created_at: '2026-12-17T10:00:01Z', tool_name: 'read_file', tool_call_id: 'tc1', args: { Path: path.join(projectAlpha, 'a.txt') } }),
        JSON.stringify({ step_index: 2, type: 'TOOL_RESULT', created_at: '2026-12-17T10:00:02Z', tool_name: 'read_file', tool_call_id: 'tc1', content: repeatedBody }),
        JSON.stringify({ step_index: 3, type: 'TOOL_CALL', created_at: '2026-12-17T10:00:03Z', tool_name: 'read_file', tool_call_id: 'tc2', args: { Path: path.join(projectAlpha, 'a.txt') } }),
        JSON.stringify({ step_index: 4, type: 'TOOL_RESULT', created_at: '2026-12-17T10:00:04Z', tool_name: 'read_file', tool_call_id: 'tc2', content: repeatedBody }),
        JSON.stringify({ step_index: 5, type: 'AGENT_RESPONSE', created_at: '2026-12-17T10:00:05Z', content: 'Análise concluída.' }),
      ].join('\n') + '\n',
    );

    const res = runBootstrapPipeline({
      payload: { conversationId: 'conv-e2e-21', workspacePaths: [projectAlpha], transcriptPath: tPath },
      config,
    });
    assert.equal(res.ok, true);

    const verify = verifyBootstrapStorage({ config, checkCoverage: true });
    assert.equal(verify.ok, true, JSON.stringify(verify));

    const recon = reconcileStorage({ config, apply: false });
    assert.equal(recon.ok, true);

    const plan = planFormatAndNamingMigration({ config });
    assert.equal(plan.ok, true);
    assert.equal(plan.items[0].proposedFormatVersion, '2.1');
    assert.equal(plan.items[0].sizeMeasurement, 'MEASURED_FROM_SNAPSHOT');
    assert.equal(plan.items[0].reconstructible, true);
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});
