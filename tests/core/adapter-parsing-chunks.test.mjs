/**
 * @fileoverview Testes do adaptador Antigravity: fontes integrais, chunks UTF-8, fallback e steps complementares.
 *
 * Escopo: testes determinísticos com fixtures sintéticas em diretórios temporários isolados.
 */

import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  parseJsonlBuffer,
  readComplementaryStepOutput,
  readSessionSources,
} from '../../tools/execution-history/adapters/antigravity/index.mjs';

function makeSourceSandbox() {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'eh-adapter-'));
  const sourceRoot = path.join(base, 'provider-sources');
  const outside = path.join(base, 'outside');
  fs.mkdirSync(sourceRoot, { recursive: true });
  fs.mkdirSync(outside, { recursive: true });
  return { base, sourceRoot, outside };
}

/**
 * Propriedade: EH-P06 (reconstrução de chunks em bytes antes de UTF-8 e detecção de lacunas).
 * Cenário: um caractere multibyte UTF-8 ("ção 🚀") dividido entre chunk 0 e chunk 1.
 * Resultado esperado: reconstrução exata sem corrupção de caractere, preservando SHA-256 original.
 */
test('reconstructs numeric chunks as raw Buffer before UTF-8 decode and detects missing chunks', () => {
  const { base, sourceRoot } = makeSourceSandbox();
  try {
    const chunksDir = path.join(sourceRoot, 'brain', 'sess-chunks', '.system_generated', 'logs', 'chunks', 'transcript_full');
    fs.mkdirSync(chunksDir, { recursive: true });

    const line = JSON.stringify({ step_index: 0, type: 'USER_INPUT', content: 'Ação 🚀 concluída' }) + '\n';
    const rawBuf = Buffer.from(line, 'utf8');
    // Divide propositalmente no meio do emoji 🚀 (4 bytes UTF-8)
    const splitPoint = rawBuf.indexOf('🚀') + 2;
    fs.writeFileSync(path.join(chunksDir, '00000000.jsonl'), rawBuf.subarray(0, splitPoint));
    fs.writeFileSync(path.join(chunksDir, '00000001.jsonl'), rawBuf.subarray(splitPoint));

    const readRes = readSessionSources({ providerSourceRoot: sourceRoot, sessionId: 'sess-chunks' });
    assert.equal(readRes.kind, 'chunks_full');
    assert.equal(readRes.integral, true);
    assert.equal(readRes.buffer.toString('utf8'), line);

    // Adiciona chunk 3 pulando chunk 2 -> deve detectar MISSING_CHUNK:00000002.jsonl
    fs.writeFileSync(path.join(chunksDir, '00000003.jsonl'), Buffer.from('{"step_index":1,"type":"USER_INPUT","content":"x"}\n'));
    const gapRes = readSessionSources({ providerSourceRoot: sourceRoot, sessionId: 'sess-chunks' });
    assert.equal(gapRes.integral, false);
    assert.ok(gapRes.limitations.includes('MISSING_CHUNK:00000002.jsonl'));
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

/**
 * Propriedade: precedência de fontes e fallback explícito para transcript truncado (§22).
 * Cenário: apenas `transcript.jsonl` existe (sem `transcript_full.jsonl`).
 * Resultado esperado: `integral = false` e limitação `TRUNCATED_SOURCE_FALLBACK`.
 */
test('marks truncated transcript fallback explicitly as non-integral', () => {
  const { base, sourceRoot } = makeSourceSandbox();
  try {
    const logsDir = path.join(sourceRoot, 'brain', 'sess-trunc', '.system_generated', 'logs');
    fs.mkdirSync(logsDir, { recursive: true });
    const truncPath = path.join(logsDir, 'transcript.jsonl');
    const content = '{"step_index":0,"type":"USER_INPUT","content":"oi"}\n';
    fs.writeFileSync(truncPath, content, 'utf8');
    const beforeSha = crypto.createHash('sha256').update(content).digest('hex');

    const res = readSessionSources({ providerSourceRoot: sourceRoot, sessionId: 'sess-trunc' });
    assert.equal(res.kind, 'transcript_truncated');
    assert.equal(res.integral, false);
    assert.ok(res.limitations.includes('TRUNCATED_SOURCE_FALLBACK'));
    assert.equal(crypto.createHash('sha256').update(fs.readFileSync(truncPath)).digest('hex'), beforeSha);
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

/**
 * Propriedade: parser JSONL resiliente a linhas inválidas e última linha incompleta (§24).
 */
test('parseJsonlBuffer preserves valid lines and flags malformed/incomplete lines', () => {
  const raw = [
    '{"step_index":0,"type":"USER_INPUT","content":"ok"}',
    '{corrupted_middle_line',
    '{"step_index":1,"type":"PLANNER_RESPONSE","content":"partial',
  ].join('\n');
  const parsed = parseJsonlBuffer(Buffer.from(raw, 'utf8'));
  assert.equal(parsed.entries.length, 3);
  assert.equal(parsed.entries[0].ok, true);
  assert.equal(parsed.entries[1].ok, false);
  assert.equal(parsed.entries[2].incomplete, true);
  assert.ok(parsed.limitations.includes('MALFORMED_JSONL_LINE:2'));
  assert.ok(parsed.limitations.includes('INCOMPLETE_TRAILING_LINE:3'));
});

/**
 * Propriedade: recuperação confinada de evidência complementar (`steps/<N>/output.txt`) (§23).
 */
test('readComplementaryStepOutput reads confined step output and blocks external symlinks', () => {
  const { base, sourceRoot, outside } = makeSourceSandbox();
  try {
    const stepsDir = path.join(sourceRoot, 'brain', 'sess-steps', '.system_generated', 'steps');
    fs.mkdirSync(path.join(stepsDir, '5'), { recursive: true });
    fs.writeFileSync(path.join(stepsDir, '5', 'output.txt'), 'full step 5 output', 'utf8');

    const okRes = readComplementaryStepOutput({ providerSourceRoot: sourceRoot, sessionId: 'sess-steps', stepNumber: 5 });
    assert.equal(okRes.ok, true);
    assert.equal(okRes.content, 'full step 5 output');

    const evilTarget = path.join(outside, 'secret.txt');
    fs.writeFileSync(evilTarget, 'secret', 'utf8');
    fs.mkdirSync(path.join(stepsDir, '6'), { recursive: true });
    fs.symlinkSync(evilTarget, path.join(stepsDir, '6', 'output.txt'));

    const blockedRes = readComplementaryStepOutput({ providerSourceRoot: sourceRoot, sessionId: 'sess-steps', stepNumber: 6 });
    assert.equal(blockedRes.ok, false);
    assert.equal(blockedRes.reason, 'COMPLEMENTARY_PATH_OUTSIDE_STEPS_DIR');
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});
