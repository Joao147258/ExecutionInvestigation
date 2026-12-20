/**
 * @fileoverview Testes de hierarquia de sessões, consolidação de subagentes e tarefas assíncronas.
 *
 * Escopo: testes determinísticos com fixtures sintéticas em diretórios temporários isolados.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { resolveBootstrapConfig } from '../../tools/execution-history/config.mjs';
import { resolveSessionHierarchy } from '../../tools/execution-history/hierarchy/resolver.mjs';
import { buildTaskGraph } from '../../tools/execution-history/hierarchy/task-graph.mjs';
import { runBootstrapPipeline } from '../../tools/execution-history/pipeline.mjs';

function makeSandbox() {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'eh-hier-async-'));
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
 * Propriedade: QG-03 — consolidação de subagente real (`invoke_subagent` + `GENERIC` envelope)
 * e rejeição de menções textuais arbitrárias.
 */
test('QG-03: consolidates confirmed delegated subagent into root history and ignores plain text mentions', () => {
  const { base, projectAlpha, sourceRoot, config } = makeSandbox();
  try {
    const rootLogs = path.join(sourceRoot, 'brain', 'root-001', '.system_generated', 'logs');
    const childLogs = path.join(sourceRoot, 'brain', 'child-001', '.system_generated', 'logs');
    fs.mkdirSync(rootLogs, { recursive: true });
    fs.mkdirSync(childLogs, { recursive: true });

    const rootTranscript = path.join(rootLogs, 'transcript_full.jsonl');
    fs.writeFileSync(
      rootTranscript,
      [
        JSON.stringify({ step_index: 0, type: 'USER_INPUT', created_at: '2026-12-17T01:00:00Z', content: 'Delegar tarefa' }),
        JSON.stringify({
          step_index: 1,
          type: 'PLANNER_RESPONSE',
          created_at: '2026-12-17T01:00:01Z',
          content: 'Ignorar menção textual {"conversationId":"fake-text-only"}',
          tool_calls: [{ id: 'call-sub-1', name: 'invoke_subagent', args: { Role: 'Auditor' } }],
        }),
        JSON.stringify({
          step_index: 2,
          type: 'GENERIC',
          exit_code: 0,
          created_at: '2026-12-17T01:00:02Z',
          content: 'Created the following subagent:\n{"conversationId":"child-001"}',
        }),
      ].join('\n') + '\n',
      'utf8',
    );

    fs.writeFileSync(
      path.join(childLogs, 'transcript_full.jsonl'),
      [
        JSON.stringify({ step_index: 0, type: 'USER_INPUT', created_at: '2026-12-17T01:00:03Z', content: 'Auditar modulo' }),
        JSON.stringify({ step_index: 1, type: 'PLANNER_RESPONSE', created_at: '2026-12-17T01:00:04Z', content: 'Parecer concluido' }),
      ].join('\n') + '\n',
      'utf8',
    );

    const res = runBootstrapPipeline({
      payload: {
        conversationId: 'root-001',
        workspacePaths: [projectAlpha],
        transcriptPath: rootTranscript,
        fullyIdle: true,
      },
      config,
    });

    assert.equal(res.ok, true);
    const md = fs.readFileSync(res.persistence.centralMdPath, 'utf8');
    assert.match(md, /child-001/);
    assert.match(md, /Parecer concluido/);
    assert.equal(res.taskGraph.nodes.some((n) => n.taskId === 'fake-text-only'), false);
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

/**
 * Propriedade: detecção de ciclos e pais conflitantes em hierarquia e grafo de tarefas.
 */
test('QG-03: detects cycles and conflicting parents as blocking limitations', () => {
  const badGraph = buildTaskGraph({
    conversationId: 'root-1',
    events: [
      { eventId: 'e1', canonicalType: 'TASK_STARTED', payload: { taskId: 'task-A', parentTaskId: 'root-1' } },
      { eventId: 'e2', canonicalType: 'TASK_STARTED', payload: { taskId: 'task-A', parentTaskId: 'other-parent' } },
      { eventId: 'e3', canonicalType: 'TASK_STARTED', payload: { taskId: 'task-B', parentTaskId: 'task-C' } },
      { eventId: 'e4', canonicalType: 'TASK_STARTED', payload: { taskId: 'task-C', parentTaskId: 'task-B' } },
    ],
    fullyIdle: true,
  });
  assert.ok(badGraph.blockingLimitations.some((l) => l.startsWith('CONFLICTING_PARENTS:task-A')));
  assert.ok(badGraph.blockingLimitations.some((l) => l.startsWith('CYCLE_DETECTED:')));

  const hierCycle = resolveSessionHierarchy({
    rootSessionId: 's1',
    loadSessionEvents: (id) => ({
      ok: true,
      events: [
        { eventId: 'c1', canonicalType: 'TOOL_CALL', payload: { toolCallId: 'tc1', toolName: 'invoke_subagent' } },
        {
          eventId: 'r1',
          canonicalType: 'TOOL_RESULT',
          correlationId: 'tc1',
          payload: { content: `Created the following subagent:\n{"conversationId":"${id === 's1' ? 's2' : 's1'}"}` },
        },
      ],
    }),
  });
  assert.ok(hierCycle.blockingLimitations.some((l) => l.startsWith('CYCLE_DETECTED:')));
});

/**
 * Propriedade: fila de pendências quando Stop dispara com tarefa assíncrona ativa e atualização tardia.
 */
test('queues pending async tasks on Stop and resolves after late completion notification', () => {
  const { base, projectAlpha, sourceRoot, config } = makeSandbox();
  try {
    const logsDir = path.join(sourceRoot, 'brain', 'root-async', '.system_generated', 'logs');
    fs.mkdirSync(logsDir, { recursive: true });
    const tPath = path.join(logsDir, 'transcript_full.jsonl');

    fs.writeFileSync(
      tPath,
      [
        JSON.stringify({ step_index: 0, type: 'USER_INPUT', created_at: '2026-12-17T02:00:00Z', content: 'Executar bg' }),
        JSON.stringify({
          step_index: 1,
          type: 'ASYNC_NOTIFICATION',
          envelopeAuth: 'VERIFIED',
          taskId: 'bg-1',
          parentTaskId: 'root-async',
          taskStatus: 'RUNNING',
          created_at: '2026-12-17T02:00:01Z',
        }),
      ].join('\n') + '\n',
      'utf8',
    );

    const r1 = runBootstrapPipeline({
      payload: { conversationId: 'root-async', workspacePaths: [projectAlpha], transcriptPath: tPath, fullyIdle: false },
      config,
    });
    assert.equal(r1.ok, true);
    assert.ok(r1.taskGraph.pendingTaskIds.includes('bg-1'));
    assert.equal(r1.states.task, 'RUNNING');

    fs.appendFileSync(
      tPath,
      JSON.stringify({
        step_index: 2,
        type: 'ASYNC_NOTIFICATION',
        envelopeAuth: 'VERIFIED',
        taskId: 'bg-1',
        parentTaskId: 'root-async',
        taskStatus: 'COMPLETED',
        exitCode: 0,
        created_at: '2026-12-17T02:00:10Z',
      }) + '\n',
      'utf8',
    );

    const r2 = runBootstrapPipeline({
      payload: { conversationId: 'root-async', workspacePaths: [projectAlpha], transcriptPath: tPath, fullyIdle: true },
      config,
    });
    assert.equal(r2.ok, true);
    assert.deepEqual(r2.taskGraph.pendingTaskIds, []);
    assert.equal(r2.states.task, 'COMPLETED');
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});
