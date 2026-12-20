/**
 * @fileoverview Testes de identidade federada, confinamento, colisão e descoberta direcionada.
 *
 * Escopo: testes determinísticos com fixtures sintéticas em diretórios temporários isolados.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { discoverProjectConversations } from '../../tools/execution-history/adapters/antigravity/discovery.mjs';
import { resolveBootstrapConfig, validateBootstrapConfig } from '../../tools/execution-history/config.mjs';
import { resolveIdentity } from '../../tools/execution-history/contracts/types.mjs';
import { runBootstrapPipeline } from '../../tools/execution-history/pipeline.mjs';

function makeSandbox() {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'eh-id-disc-'));
  const projectAlpha = path.join(base, 'project-alpha');
  const projectBeta = path.join(base, 'project-beta');
  const sourceRoot = path.join(base, 'provider-sources');
  const outsideDir = path.join(base, 'outside-secret');
  const centralDir = path.join(base, 'central');
  const mirrorDir = path.join(projectAlpha, 'records', 'execution-history');
  const stateDir = path.join(base, 'state');

  fs.mkdirSync(projectAlpha, { recursive: true });
  fs.mkdirSync(projectBeta, { recursive: true });
  fs.mkdirSync(sourceRoot, { recursive: true });
  fs.mkdirSync(outsideDir, { recursive: true });

  const config = resolveBootstrapConfig({
    expectedWorkspaceRoot: projectAlpha,
    centralDir,
    mirrorDir,
    stateDir,
    allowedSourceRoots: [sourceRoot],
  });

  return { base, projectAlpha, projectBeta, sourceRoot, outsideDir, config };
}

/**
 * Propriedade: validação de fronteiras da configuração.
 * Cenário: central e espelho apontando para o mesmo caminho ou raiz vazia.
 * Resultado esperado: rejeição explícita sem iniciar pipeline.
 */
test('config validation rejects invalid or colliding storage boundaries', () => {
  const { base, config } = makeSandbox();
  try {
    assert.equal(validateBootstrapConfig(config).valid, true);
    assert.equal(validateBootstrapConfig({ ...config, mirrorDir: config.centralDir }).valid, false);
    assert.equal(validateBootstrapConfig({ ...config, timezone: 'Invalid/Zone' }).valid, false);
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

/**
 * Propriedade: EH-P02 (isolamento por projeto) e bloqueio de symlinks externos.
 * Cenário: workspace válido, projeto estrangeiro, conflito entre dois workspaces e symlink externo.
 * Resultado esperado: CONFIRMED apenas para associação legítima; UNASSOCIATED/AMBIGUOUS/INVALID nos demais.
 */
test('QG-01: confirms valid workspace and rejects foreign workspace, conflicts, and symlink escapes', () => {
  const { base, projectAlpha, projectBeta, sourceRoot, outsideDir, config } = makeSandbox();
  try {
    const transcript = path.join(sourceRoot, 'conv-001.jsonl');
    fs.writeFileSync(transcript, '{"step_index":0,"type":"USER_INPUT","content":"hello"}\n', 'utf8');

    assert.equal(
      resolveIdentity({
        payload: { conversationId: 'conv-001', workspacePaths: [projectAlpha], transcriptPath: transcript },
        config,
      }).status,
      'CONFIRMED',
    );
    assert.equal(
      resolveIdentity({
        payload: { conversationId: 'conv-002', workspacePaths: [projectBeta], transcriptPath: transcript },
        config,
      }).status,
      'UNASSOCIATED',
    );
    assert.equal(
      resolveIdentity({
        payload: { conversationId: 'conv-003', workspacePaths: [projectAlpha, projectBeta], transcriptPath: transcript },
        config,
      }).status,
      'AMBIGUOUS',
    );

    const outsideTranscript = path.join(outsideDir, 'evil.jsonl');
    fs.writeFileSync(outsideTranscript, '{"type":"USER_INPUT","content":"hi"}\n', 'utf8');
    const symlinkTranscript = path.join(sourceRoot, 'symlink-escape.jsonl');
    fs.symlinkSync(outsideTranscript, symlinkTranscript);

    const escapeRes = resolveIdentity({
      payload: { conversationId: 'conv-004', workspacePaths: [projectAlpha], transcriptPath: symlinkTranscript },
      config,
    });
    assert.equal(escapeRes.status, 'INVALID');
    assert.match(escapeRes.limitations.join(','), /TRANSCRIPT_OUTSIDE_ALLOWED_SOURCE_ROOTS/);
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

/**
 * Propriedade: bloqueio de colisão de identidade em mudança de raiz do projeto (§9).
 * Cenário: `registry.json` já pertence a outro `canonicalWorkspaceRoot`.
 * Resultado esperado: persistência bloqueada (`IDENTITY_COLLISION_DETECTED`) sem sobrescrever.
 */
test('QG-01 collision guard: blocks persistence when registry has conflicting canonicalWorkspaceRoot', () => {
  const { base, projectAlpha, projectBeta, sourceRoot, config } = makeSandbox();
  try {
    const transcript = path.join(sourceRoot, 'conv-col.jsonl');
    fs.writeFileSync(transcript, '{"step_index":0,"type":"USER_INPUT","content":"hello"}\n', 'utf8');
    fs.mkdirSync(config.stateDir, { recursive: true });
    fs.writeFileSync(
      path.join(config.stateDir, 'registry.json'),
      JSON.stringify({ schemaVersion: '2.0', canonicalWorkspaceRoot: projectBeta, conversations: {} }),
      'utf8',
    );

    const res = runBootstrapPipeline({
      payload: { conversationId: 'conv-col', workspacePaths: [projectAlpha], transcriptPath: transcript },
      config,
    });
    assert.equal(res.ok, false);
    assert.equal(res.blocked, true);
    assert.match(res.reason, /IDENTITY_COLLISION_DETECTED/);
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

/**
 * Propriedade: descoberta direcionada e classificação de conversas ausentes/desatualizadas (§18–§19).
 * Cenário: `history.jsonl` contém sessões do projeto Alpha e do projeto Beta.
 * Resultado esperado: apenas sessões do projeto Alpha são descobertas, classificadas como UNEXPORTED.
 */
test('targeted discovery filters strictly by canonicalWorkspaceRoot and detects UNEXPORTED sessions', () => {
  const { base, projectAlpha, projectBeta, sourceRoot, config } = makeSandbox();
  try {
    const logsAlpha = path.join(sourceRoot, 'brain', 'alpha-1', '.system_generated', 'logs');
    fs.mkdirSync(logsAlpha, { recursive: true });
    fs.writeFileSync(path.join(logsAlpha, 'transcript_full.jsonl'), '{"type":"USER_INPUT","content":"a"}\n', 'utf8');

    const logsBeta = path.join(sourceRoot, 'brain', 'beta-1', '.system_generated', 'logs');
    fs.mkdirSync(logsBeta, { recursive: true });
    fs.writeFileSync(path.join(logsBeta, 'transcript_full.jsonl'), '{"type":"USER_INPUT","content":"b"}\n', 'utf8');

    fs.writeFileSync(
      path.join(sourceRoot, 'history.jsonl'),
      [
        JSON.stringify({ workspace: projectAlpha, conversationId: 'alpha-1', timestamp: 1797475454127 }),
        JSON.stringify({ workspace: projectBeta, conversationId: 'beta-1', timestamp: 1797475454128 }),
      ].join('\n') + '\n',
      'utf8',
    );

    const disc = discoverProjectConversations({ config, registry: null });
    assert.equal(disc.conversations.length, 1);
    assert.equal(disc.conversations[0].conversationId, 'alpha-1');
    assert.equal(disc.conversations[0].status, 'UNEXPORTED');
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});
