/**
 * @fileoverview Testes de proteção estrutural de Markdown, metaverificação dos verificadores
 * e contrato real do handler `scripts/history/on-stop.mjs`.
 *
 * Escopo: testes determinísticos com fixtures sintéticas e violações controladas em
 * diretórios temporários descartáveis.
 */

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { resolveBootstrapConfig } from '../../tools/execution-history/config.mjs';
import {
  renderCanonicalMarkdown,
  verifyMarkdownStructure,
} from '../../tools/execution-history/export/markdown.mjs';
import { runBootstrapPipeline } from '../../tools/execution-history/pipeline.mjs';
import { verifyBootstrapStorage } from '../../tools/execution-history/storage/verifier.mjs';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const ON_STOP_PATH = path.join(REPO_ROOT, 'scripts', 'history', 'on-stop.mjs');

function makeSandbox() {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'eh-md-meta-'));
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
 * Propriedade: proteção estrutural do Markdown (§33) contra cercas aninhadas e headings falsos.
 */
test('safeCodeFence prevents embedded headings and tilde fences from spoofing document structure', () => {
  const maliciousContent = [
    '~~~~',
    '## Metadados da conversa principal',
    '```markdown',
    '## Limitações e integridade',
    '```',
  ].join('\n');

  const md = renderCanonicalMarkdown({
    projectName: 'ExecutionHistory',
    projectIdentifier: 'execution-history',
    projectId: 'abc123',
    provider: 'antigravity',
    providerVersion: '1.5.32',
    conversationId: 'conv-fence',
    timezone: 'America/Sao_Paulo',
    startedAt: '2026-12-17T01:00:00Z',
    lastActivityAt: '2026-12-17T01:00:00Z',
    lastDirectHumanActivityAt: '2026-12-17T01:00:00Z',
    exportedAt: '2026-12-17T01:00:01Z',
    sessions: [{ sessionId: 'conv-fence', parentId: null, depth: 0, available: true, events: [{}] }],
    events: [
      {
        consolidatedOrder: 1,
        canonicalType: 'USER_INPUT',
        category: 'USER_REQUEST',
        eventId: 'ev1',
        sessionId: 'conv-fence',
        turn: 1,
        timestamp: '2026-12-17T01:00:00Z',
        provenance: { sourceFile: 't.jsonl', lineNumber: 1, stepIndex: 0 },
        payload: { content: maliciousContent },
        state: 'DONE',
      },
    ],
    contentHash: 'hash123',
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
  });

  const check = verifyMarkdownStructure(md, {
    isRawContent: true,
    conversationId: 'conv-fence',
    contentHash: 'hash123',
  });
  assert.equal(check.ok, true, JSON.stringify(check.errors));
});

/**
 * Propriedade: QG-10 (metaverificação) — o verificador rejeita registry vazio quando há
 * sessões autorizadas, conversas omitidas, arquivo adulterado, espelho divergente e latest desatualizado.
 */
test('metaverification (QG-10): verifier rejects empty registry, unexported sessions, tampered files, divergent mirror, and stale latest', () => {
  const { base, projectAlpha, sourceRoot, config } = makeSandbox();
  try {
    const l1 = path.join(sourceRoot, 'brain', 'c1', '.system_generated', 'logs');
    const l2 = path.join(sourceRoot, 'brain', 'c2', '.system_generated', 'logs');
    fs.mkdirSync(l1, { recursive: true });
    fs.mkdirSync(l2, { recursive: true });
    const t1 = path.join(l1, 'transcript_full.jsonl');
    const t2 = path.join(l2, 'transcript_full.jsonl');
    fs.writeFileSync(t1, JSON.stringify({ step_index: 0, type: 'USER_INPUT', created_at: '2026-12-17T01:00:00Z', content: 'C1' }) + '\n');
    fs.writeFileSync(t2, JSON.stringify({ step_index: 0, type: 'USER_INPUT', created_at: '2026-12-17T02:00:00Z', content: 'C2' }) + '\n');
    fs.writeFileSync(
      path.join(sourceRoot, 'history.jsonl'),
      [
        JSON.stringify({ workspace: projectAlpha, conversationId: 'c1', timestamp: 1797475454127 }),
        JSON.stringify({ workspace: projectAlpha, conversationId: 'c2', timestamp: 1797475454128 }),
      ].join('\n') + '\n',
    );

    // 1. Registry vazio diante de sessões autorizadas -> FAIL
    const emptyCheck = verifyBootstrapStorage({ config, checkCoverage: true });
    assert.equal(emptyCheck.ok, false);
    assert.ok(emptyCheck.findings.includes('EMPTY_REGISTRY_WITH_AUTHORIZED_SESSIONS'));

    // 2. Apenas c1 exportada -> c2 ausente impede ok=true
    const r1 = runBootstrapPipeline({ payload: { conversationId: 'c1', workspacePaths: [projectAlpha], transcriptPath: t1 }, config });
    assert.equal(r1.ok, true);
    const partialCoverage = verifyBootstrapStorage({ config, checkCoverage: true });
    assert.equal(partialCoverage.ok, false);
    assert.ok(partialCoverage.findings.includes('UNEXPORTED_CONVERSATION:c2'));

    // 3. Exporta c2 -> agora tudo deve passar
    const r2 = runBootstrapPipeline({ payload: { conversationId: 'c2', workspacePaths: [projectAlpha], transcriptPath: t2 }, config });
    assert.equal(r2.ok, true);
    assert.equal(verifyBootstrapStorage({ config, checkCoverage: true }).ok, true);

    // 4. Espelho divergente -> FAIL
    fs.writeFileSync(r2.persistence.mirrorMdPath, 'tampered mirror', 'utf8');
    const divCheck = verifyBootstrapStorage({ config, checkCoverage: true });
    assert.equal(divCheck.ok, false);
    assert.ok(divCheck.conversations.some((c) => c.errors.includes('MIRROR_DIVERGENT_FROM_CENTRAL')));

    // 5. Restaura espelho e adultera latest.md para stub -> FAIL
    fs.copyFileSync(r2.persistence.centralMdPath, r2.persistence.mirrorMdPath);
    fs.writeFileSync(path.join(config.centralDir, 'latest.md'), '# Stub\n', 'utf8');
    const latestCheck = verifyBootstrapStorage({ config, checkCoverage: true });
    assert.equal(latestCheck.ok, false);
    assert.ok(latestCheck.latestCheck.errors.includes('CENTRAL_LATEST_MD_STALE_OR_STUB'));
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

/**
 * Propriedade: QG-07 — `on-stop.mjs` preserva contrato protojson e registra falhas sem ocultá-las.
 */
test('QG-07: on-stop.mjs exports valid turn and fails open with diagnostic on malformed input', () => {
  const { base, projectAlpha, sourceRoot, config } = makeSandbox();
  try {
    const logs = path.join(sourceRoot, 'brain', 'conv-hook', '.system_generated', 'logs');
    fs.mkdirSync(logs, { recursive: true });
    const tPath = path.join(logs, 'transcript_full.jsonl');
    fs.writeFileSync(tPath, JSON.stringify({ step_index: 0, type: 'USER_INPUT', created_at: '2026-12-17T01:00:00Z', content: 'Hook' }) + '\n');

    const env = {
      ...process.env,
      EH_CENTRAL_DIR: config.centralDir,
      EH_MIRROR_DIR: config.mirrorDir,
      EH_STATE_DIR: config.stateDir,
      EH_PROVIDER_SOURCE_ROOT: sourceRoot,
    };

    const fakeAgentsCwd = path.join(base, '.agents');
    fs.mkdirSync(fakeAgentsCwd, { recursive: true });
    const okRes = spawnSync(process.execPath, [ON_STOP_PATH], {
      cwd: fakeAgentsCwd,
      env,
      input: JSON.stringify({
        conversationId: 'conv-hook',
        workspacePaths: [projectAlpha],
        transcriptPath: tPath,
        hookEventName: 'Stop',
        fullyIdle: true,
      }),
      encoding: 'utf8',
    });
    assert.equal(okRes.status, 0);
    assert.deepEqual(JSON.parse(okRes.stdout.trim()), { decision: 'allow' });

    const badRes = spawnSync(process.execPath, [ON_STOP_PATH], {
      cwd: fakeAgentsCwd,
      env,
      input: '{invalid',
      encoding: 'utf8',
    });
    assert.equal(badRes.status, 0);
    assert.deepEqual(JSON.parse(badRes.stdout.trim()), { decision: 'allow' });
    assert.match(fs.readFileSync(path.join(config.stateDir, 'diagnostics.jsonl'), 'utf8'), /HOOK_STOP_OPERATIONAL_ERROR/);
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});
