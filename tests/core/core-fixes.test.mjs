/**
 * @fileoverview Testes das correções do núcleo (CHG-01, CHG-02, CHG-06, CHG-07, CHG-08).
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { resolveBootstrapConfig } from '../../tools/execution-history/config.mjs';
import { safeRealpath, validateStopHookPayload } from '../../tools/execution-history/contracts/types.mjs';
import { runBootstrapPipeline } from '../../tools/execution-history/pipeline.mjs';
import { sanitizeString } from '../../tools/execution-history/processing/sanitizer.mjs';
import { withLock } from '../../tools/execution-history/storage/locks.mjs';
import { verifyBootstrapStorage } from '../../tools/execution-history/storage/verifier.mjs';

test('CHG-01: sanitizer redacts quoted secrets with spaces, DB/queue URLs, and handles repeated calls without /g statefulness', () => {
  const input1 = 'password="my secret with spaces" api_key=\'another secret token\'';
  const r1 = sanitizeString(input1);
  assert.equal(r1.sanitized, 'password="[REDACTED:SECRET_VALUE]" api_key=\'[REDACTED:SECRET_VALUE]\'');
  assert.equal(r1.redactionCount, 2);

  // Repeated check on already redacted string must not leak or oscillate
  const r1Again = sanitizeString(r1.sanitized);
  assert.equal(r1Again.redactionCount, 0);
  assert.equal(r1Again.sanitized, r1.sanitized);

  const dbUrls = [
    'postgres://admin:s3cr3tPass@db.internal:5432/prod',
    'mongodb+srv://user:p4ssw0rd@cluster0.example.net/app',
    'redis://default:redisSecret@cache.local:6379',
    'amqp://mqUser:mqPass@rabbit.local:5672/',
  ];
  for (const url of dbUrls) {
    const res = sanitizeString(url);
    assert.ok(!res.sanitized.includes('s3cr3tPass') && !res.sanitized.includes('p4ssw0rd') && !res.sanitized.includes('redisSecret') && !res.sanitized.includes('mqPass'));
    assert.match(res.sanitized, /\[REDACTED:USER\]:\[REDACTED:PASS\]@/);
  }
});

test('CHG-02 & CHG-07: withLock cleans 0-byte and corrupted orphan locks after staleMs using injected clock', () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'eh-lock-fix-'));
  try {
    const stateDir = path.join(base, 'state');
    const locksDir = path.join(stateDir, 'locks');
    fs.mkdirSync(locksDir, { recursive: true });

    // 0-byte orphan lock
    const zeroLock = path.join(locksDir, 'zero-key.lock');
    fs.writeFileSync(zeroLock, '');
    const statZero = fs.statSync(zeroLock);
    let ranZero = false;
    withLock(stateDir, 'zero-key', () => { ranZero = true; }, {
      staleMs: 1000,
      now: () => statZero.mtimeMs + 5000,
    });
    assert.equal(ranZero, true);
    assert.equal(fs.existsSync(zeroLock), false);

    // Corrupted JSON orphan lock
    const corruptLock = path.join(locksDir, 'corrupt-key.lock');
    fs.writeFileSync(corruptLock, '{not-valid-json');
    const statCorrupt = fs.statSync(corruptLock);
    let ranCorrupt = false;
    withLock(stateDir, 'corrupt-key', () => { ranCorrupt = true; }, {
      staleMs: 1000,
      now: () => statCorrupt.mtimeMs + 5000,
    });
    assert.equal(ranCorrupt, true);
    assert.equal(fs.existsSync(corruptLock), false);
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('CHG-06 & CHG-08: pipeline consumes valid payload.rootConversationId, rejects invalid one, and supports adapter injection', () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'eh-pipeline-fix-'));
  try {
    const ws = path.join(base, 'ws');
    const src = path.join(base, 'src');
    fs.mkdirSync(ws, { recursive: true });
    fs.mkdirSync(src, { recursive: true });
    const tPath = path.join(src, 't.jsonl');
    fs.writeFileSync(tPath, '');

    const badPayload = validateStopHookPayload({
      conversationId: 'conv-child',
      rootConversationId: '../escape',
      workspacePaths: [ws],
    });
    assert.equal(badPayload.valid, false);
    assert.ok(badPayload.errors.some((e) => e.includes('INVALID_ROOT_CONVERSATION_ID')));

    const config = resolveBootstrapConfig({
      expectedWorkspaceRoot: ws,
      centralDir: path.join(base, 'central'),
      mirrorDir: path.join(base, 'mirror'),
      stateDir: path.join(base, 'state'),
      allowedSourceRoots: [src],
      projectName: 'FixTest',
      projectIdentifier: 'fix-test',
      directoryKey: 'FixTest',
    });

    let customAdapterCalled = false;
    const result = runBootstrapPipeline({
      payload: {
        conversationId: 'conv-child-1',
        rootConversationId: 'conv-root-1',
        workspacePaths: [ws],
        transcriptPath: tPath,
        fullyIdle: true,
      },
      config,
      dryRun: true,
      requireTranscriptPath: true,
      now: () => new Date('2026-12-20T12:00:00Z'),
      adapter: {
        readSessionSources: ({ sessionId }) => {
          customAdapterCalled = true;
          const line = JSON.stringify({
            step_index: 0,
            type: 'USER_INPUT',
            created_at: '2026-12-20T11:59:00Z',
            content: `msg for ${sessionId}`,
          }) + '\n';
          return {
            buffer: Buffer.from(line, 'utf8'),
            usedSources: [`mock:${sessionId}`],
            omittedSources: [],
            integral: true,
          };
        },
      },
    });
    assert.equal(customAdapterCalled, true);
    assert.equal(result.ok, true);
    assert.equal(result.identity.conversationId, 'conv-root-1');
    assert.ok(result.identity.evidence.includes('PAYLOAD_ROOT_CONVERSATION_ID'));

    // Verifier adapter injection
    const vRes = verifyBootstrapStorage({
      config,
      checkCoverage: true,
      adapter: {
        discoverProjectConversations: () => ({ conversations: [], limitations: [] }),
      },
    });
    assert.equal(vRes.ok, false); // Registry missing
    assert.ok(vRes.findings.includes('REGISTRY_MISSING'));
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('safeRealpath classifies NOT_FOUND vs OK', () => {
  const missing = safeRealpath('/tmp/definitely-does-not-exist-eh-test-xyz');
  assert.equal(missing.real, null);
  assert.equal(missing.status, 'NOT_FOUND');
  assert.equal(missing.code, 'ENOENT');

  const ok = safeRealpath(os.tmpdir());
  assert.ok(ok.real);
  assert.equal(ok.status, 'OK');
  assert.equal(ok.code, null);
});

test('verifier reports non-null reason and errors when mirrorCheck fails', () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'eh-mirror-fail-'));
  try {
    const ws = path.join(base, 'ws');
    const central = path.join(base, 'central');
    const mirror = path.join(base, 'mirror');
    const state = path.join(base, 'state');
    const srcRoot = path.join(base, 'src');
    fs.mkdirSync(ws, { recursive: true });
    fs.mkdirSync(srcRoot, { recursive: true });

    const config = resolveBootstrapConfig({
      expectedWorkspaceRoot: ws,
      centralDir: central,
      mirrorDir: mirror,
      stateDir: state,
      allowedSourceRoots: [srcRoot],
    });

    const res = runBootstrapPipeline({
      payload: {
        conversationId: 'conv-mirror-1',
        workspacePaths: [ws],
        fullyIdle: true,
      },
      config,
      requireTranscriptPath: false,
      adapter: {
        readSessionSources: (sessionId) => ({
          buffer: Buffer.from(
            JSON.stringify({
              step_index: 0,
              type: 'USER_INPUT',
              created_at: '2026-12-20T12:00:00Z',
              content: `hello ${sessionId}`,
            }) + '\n',
            'utf8',
          ),
          usedSources: [`mock:${sessionId}`],
          omittedSources: [],
          integral: true,
        }),
      },
    });
    assert.equal(res.ok, true);

    // Corrupt mirror latest.md to force a mirrorCheck FAIL
    fs.writeFileSync(path.join(mirror, 'latest.md'), 'corrupted\n', 'utf8');

    const vRes = verifyBootstrapStorage({
      config,
      checkCoverage: false,
    });
    assert.equal(vRes.mirrorCheck.status, 'FAIL');
    assert.equal(typeof vRes.mirrorCheck.reason, 'string');
    assert.ok(vRes.mirrorCheck.reason.length > 0);
    assert.ok(Array.isArray(vRes.mirrorCheck.errors));
    assert.ok(vRes.mirrorCheck.errors.length > 0);
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});
