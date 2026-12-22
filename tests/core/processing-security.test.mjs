/**
 * @fileoverview Testes de normalização, correlação FIFO, sanitização e regressão de placeholder.
 *
 * Escopo: testes determinísticos com fixtures sintéticas em diretórios temporários isolados.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { parseJsonlBuffer } from '../../tools/execution-history/adapters/antigravity/parser.mjs';
import { normalizeSessionEvents } from '../../tools/execution-history/processing/normalizer.mjs';
import {
  containsUnredactedSecret,
  sanitizeDiagnostic,
  sanitizeString,
  sanitizeValue,
} from '../../tools/execution-history/processing/sanitizer.mjs';
import { checkSecurity } from '../../tools/platform/index.mjs';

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

test('KNOWN_TOKEN_PREFIX preserves common CLI flags and package names while redacting delimited synthetic tokens', () => {
  const intactInputs = [
    '--dangerously-skip-permissions',
    'npx agy --dangerously-skip-permissions --model gemini',
    'skill-creator',
    'skills-directory',
    'npm-shrinkwrap.json',
    'path/to/skills-directory/skill-creator/SKILL.md',
  ];

  for (const text of intactInputs) {
    const res = sanitizeString(text);
    assert.equal(res.sanitized, text, `Expected intact text for: ${text}`);
    assert.equal(res.redactionCount, 0);
  }

  // Tokens sintéticos montados em partes (nunca credenciais reais)
  const syntheticTokens = [
    'sk' + '-A1b2C3d4E5f6G7h8',
    'sk' + '_test_1234567890ab',
    'ghp' + '_A1b2C3d4E5f6G7h8I9j0',
    'github_pat' + '_A1b2C3d4E5f6G7h8I9j0',
    'npm' + '_A1b2C3d4E5f6G7h8I9j0',
    'AIza' + 'SyA1b2C3d4E5f6G7h8',
    'AKIA' + '1234567890ABCDEF12',
    'xoxb' + '-1234567890-abcdef',
  ];

  for (const tok of syntheticTokens) {
    const wrapped = `prefix (${tok}), "${tok}";`;
    const first = sanitizeString(wrapped);
    assert.equal(first.sanitized.includes(tok), false, `Token leaked: ${tok}`);
    assert.equal(first.redactionCount, 2);
    assert.equal(first.sanitized, 'prefix ([REDACTED:SECRET_TOKEN]), "[REDACTED:SECRET_TOKEN]";');

    // Idempotência na repetição da sanitização
    const second = sanitizeString(first.sanitized);
    assert.equal(second.sanitized, first.sanitized);
    assert.equal(second.redactionCount, 0);
  }

  // Diagnósticos não expõem fragmentos sensíveis
  const diag = sanitizeDiagnostic(new Error(`failed with ${syntheticTokens[0]} and ${syntheticTokens[2]}`));
  assert.equal(diag.includes(syntheticTokens[0]), false);
  assert.equal(diag.includes(syntheticTokens[2]), false);
  assert.ok(diag.includes('[REDACTED:SECRET_TOKEN]'));
});

test('parity between sanitizer KNOWN_TOKEN_PREFIX and quality-checks checkSecurity', () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'sec-parity-'));
  try {
    // Prefixos cobertos por ambas as políticas (sk-, ghp_, github_pat_, npm_, AKIA)
    const sharedSecret = 'ghp' + '_1234567890abcdefghij1234';
    const sharedOpenAi = 'sk' + '-1234567890abcdefghij1234';
    const commonWords = '--dangerously-skip-permissions skill-creator skills-directory npm-shrinkwrap.json';

    const cleanDir = path.join(base, 'clean');
    fs.mkdirSync(cleanDir, { recursive: true });
    fs.writeFileSync(path.join(cleanDir, 'notes.md'), `${commonWords}\n`, 'utf8');
    assert.equal(checkSecurity({ target: cleanDir }).status, 'PASS');
    assert.equal(sanitizeString(commonWords).redactionCount, 0);

    const leakDir = path.join(base, 'leak');
    fs.mkdirSync(leakDir, { recursive: true });
    fs.writeFileSync(path.join(leakDir, 'leak.md'), `${sharedSecret}\n${sharedOpenAi}\n`, 'utf8');
    const secRes = checkSecurity({ target: leakDir });
    assert.equal(secRes.status, 'FAIL');
    assert.ok(secRes.findings.some((f) => f.rule === 'GITHUB_TOKEN'));
    assert.ok(secRes.findings.some((f) => f.rule === 'OPENAI_LIKE_KEY'));

    assert.equal(sanitizeString(sharedSecret).redactionCount, 1);
    assert.equal(sanitizeString(sharedOpenAi).redactionCount, 1);
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});
