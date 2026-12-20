/**
 * @fileoverview Testes de normalização, correlação FIFO, sanitização e regressão de placeholder.
 *
 * Escopo: testes determinísticos com fixtures sintéticas em diretórios temporários isolados.
 */

import assert from 'node:assert/strict';
import test from 'node:test';
import { parseJsonlBuffer } from '../../tools/execution-history/adapters/antigravity/parser.mjs';
import { normalizeSessionEvents } from '../../tools/execution-history/processing/normalizer.mjs';
import {
  containsUnredactedSecret,
  sanitizeValue,
} from '../../tools/execution-history/processing/sanitizer.mjs';

/**
 * Propriedade: regressão do defeito observado na conversa `67a5643d` —
 * placeholders `[REDACTED:...]` gerados pelo próprio sanitizador não devem
 * disparar falso positivo em `containsUnredactedSecret`.
 */
test('QG-04 regression: redacted placeholders do not trigger containsUnredactedSecret', () => {
  const syntheticHome = ['', 'home', 'sampleuser'].join('/');
  const input = {
    auth: 'Bearer ghp_1234567890abcdef123456',
    kv: 'api_key=sk-abcdefghij1234567890',
    pass: 'password="mySecretValue123"',
    cookie: 'cookie: session_id=abc123xyz',
    url: 'https://alice:s3cr3tPass@registry.example.com/pkg',
    pem: '-----BEGIN RSA PRIVATE KEY-----\nMIIEowIBAAKCAQEA\n-----END RSA PRIVATE KEY-----',
    homePath: `${syntheticHome}/workspace`,
  };

  const internalRes = sanitizeValue(input, { profile: 'internal' });
  const serialized = JSON.stringify(internalRes.sanitized);
  assert.equal(containsUnredactedSecret(serialized), false);
  assert.ok(internalRes.redactionCount >= 6);

  const externalRes = sanitizeValue(input, { profile: 'external' });
  assert.equal(externalRes.sanitized.homePath.includes('sampleuser'), false);
  assert.match(externalRes.sanitized.homePath, /<REDACTED_HOME>/);
});

/**
 * Propriedade: EH-P04 / QG-11 — correlação FIFO para chamadas paralelas, remoção
 * conservadora de ANSI e preservação de falhas intermediárias e solicitações repetidas.
 */
test('QG-02 & QG-11: FIFO tool correlation, ANSI normalization, repeated prompts, and unknowns preserved', () => {
  const lines = [
    JSON.stringify({ step_index: 0, type: 'USER_INPUT', created_at: '2026-12-17T01:00:00Z', content: 'Verificar status' }),
    JSON.stringify({
      step_index: 1,
      type: 'PLANNER_RESPONSE',
      created_at: '2026-12-17T01:00:01Z',
      content: 'Executando\x1B[32m duas\x1B[0m ferramentas\nCommand exited with code 0',
      tool_calls: [
        { name: 'read_file', args: { Path: 'a.txt' } },
        { name: 'run_command', args: { CommandLine: 'false' } },
      ],
    }),
    JSON.stringify({ step_index: 2, type: 'GENERIC', created_at: '2026-12-17T01:00:02Z', content: 'conteudo a.txt' }),
    JSON.stringify({ step_index: 3, type: 'GENERIC', exit_code: 1, created_at: '2026-12-17T01:00:03Z', content: 'Command failed' }),
    JSON.stringify({ step_index: 4, type: 'USER_INPUT', created_at: '2026-12-17T01:00:04Z', content: 'Verificar status' }),
    JSON.stringify({ step_index: 5, type: 'CUSTOM_FUTURE_EVENT', created_at: '2026-12-17T01:00:05Z', data: 123 }),
  ].join('\n');

  const parsedResult = parseJsonlBuffer(Buffer.from(lines, 'utf8'));
  const norm = normalizeSessionEvents({
    parsedResult,
    readResult: { provider: 'antigravity', primaryPath: 'transcript_full.jsonl', integral: true },
    sessionId: 'sess-norm',
    rootSessionId: 'sess-norm',
  });

  // Solicitação repetida legítima preservada duas vezes
  const userInputs = norm.events.filter((e) => e.canonicalType === 'USER_INPUT');
  assert.equal(userInputs.length, 2);

  // ANSI removido
  const agentMsg = norm.events.find((e) => e.canonicalType === 'AGENT_RESPONSE');
  assert.equal(agentMsg.payload.content.includes('\x1B['), false);
  assert.ok(norm.transformations.ansiStrippedCount >= 1);

  // FIFO pareou read_file -> TOOL_RESULT e run_command -> COMMAND_OUTPUT com exitCode 1
  const toolCalls = norm.events.filter((e) => e.canonicalType === 'TOOL_CALL' || e.canonicalType === 'COMMAND');
  const results = norm.events.filter((e) => e.canonicalType === 'TOOL_RESULT' || e.canonicalType === 'COMMAND_OUTPUT');
  assert.equal(toolCalls.length, 2);
  assert.equal(results.length, 2);
  assert.equal(results[0].correlationId, toolCalls[0].correlationId);
  assert.equal(results[1].correlationId, toolCalls[1].correlationId);
  assert.equal(results[1].payload.exitCode, 1);

  // Evento desconhecido preservado
  assert.ok(norm.events.some((e) => e.canonicalType === 'UNKNOWN' && e.nativeType === 'CUSTOM_FUTURE_EVENT'));
});
