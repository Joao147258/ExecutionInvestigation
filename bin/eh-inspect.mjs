#!/usr/bin/env node
/**
 * @fileoverview Investigador multi-diretório standalone (`eh-inspector`).
 *
 * Responsabilidade:
 * Consultar e exportar históricos de execução de múltiplos diretórios em modo
 * somente leitura nos alvos investigados (`noMirror: true`), preservando a origem
 * de cada sessão (`canonicalWorkspaceRoot`, `projectId`, `workspaceStatus`,
 * `matchConfidence`, `sourceRef`) sem fundir registries distintos.
 *
 * @see ../tools/execution-history/config.mjs
 */

import path from 'node:path';
import {
  discoverProjectConversations,
  listRegisteredWorkspaces,
} from '../tools/execution-history/adapters/antigravity/discovery.mjs';
import { resolveBootstrapConfig } from '../tools/execution-history/config.mjs';
import { runBootstrapPipeline } from '../tools/execution-history/pipeline.mjs';
import { readRegistryReadOnly } from '../tools/execution-history/storage/registry.mjs';

function getArgValues(args, flag) {
  const values = [];
  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === flag && args[i + 1] && !args[i + 1].startsWith('--')) {
      values.push(args[i + 1]);
    }
  }
  return values;
}

function getArgValue(args, flag) {
  const vals = getArgValues(args, flag);
  return vals.length > 0 ? vals[0] : null;
}

function printHelp() {
  process.stdout.write(`eh-inspector — Investigador Multi-Diretório do Execution History

Uso:
  node bin/eh-inspect.mjs --list-workspaces [--provider-source-root <dir>] [--json]
  node bin/eh-inspect.mjs --workspace <dir> [--workspace <dir2> ...] --list [--json]
  node bin/eh-inspect.mjs --workspace <dir> --inspect <conversationId> [--json]
  node bin/eh-inspect.mjs --workspace <dir> --export <conversationId> [--output-dir <dir>] [--dry-run] [--json]
  node bin/eh-inspect.mjs --project-id <id> --list [--provider-source-root <dir>] [--json]

Opções:
  --list-workspaces             Lista workspaces registrados em history.jsonl (somente leitura)
  --workspace <dir>             Diretório-alvo (repetível para investigação conjunta)
  --project-id <id>             Seleciona workspace histórico pelo projectId
  --list                        Lista sessões do(s) workspace(s) selecionado(s)
  --inspect <conversationId>    Inspeciona metadados e status de uma conversa
  --export <conversationId>     Exporta Markdown v2.1 para ~/Documentos/ExecutionHistory/<projeto> (ou --output-dir), sem alterar o alvo
  --output-dir <dir>            Sobrescreve o destino padrão com uma área externa delimitada
  --provider-source-root <dir>  Raiz alternativa das fontes do provedor
  --dry-run                     Simula exportação sem gravar em disco
  --json                        Saída estruturada em JSON (padrão)
  --help                        Exibe esta ajuda
`);
}

function resolveTargets(args, sourceRoot) {
  const workspaces = getArgValues(args, '--workspace');
  const projectIds = getArgValues(args, '--project-id');
  const targets = workspaces.map((w) => ({
    workspacePath: w,
    sourceRef: `cli:--workspace:${w}`,
  }));

  if (projectIds.length > 0) {
    const listed = listRegisteredWorkspaces({ providerSourceRoot: sourceRoot });
    for (const pid of projectIds) {
      const match = listed.workspaces.find((w) => w.projectId === pid);
      if (match) {
        targets.push({
          workspacePath: match.workspacePath,
          sourceRef: `history.jsonl:projectId:${pid}`,
        });
      } else {
        targets.push({
          workspacePath: null,
          missingProjectId: pid,
          sourceRef: `history.jsonl:projectId:${pid}`,
        });
      }
    }
  }
  return targets;
}

function buildInspectorConfig({ workspacePath, sourceRoot, outputDir }) {
  const baseCfg = resolveBootstrapConfig({
    expectedWorkspaceRoot: workspacePath,
    noMirror: true,
    allowedSourceRoots: [sourceRoot],
  });
  if (!outputDir) return baseCfg;
  const resolvedOut = path.resolve(outputDir);
  return resolveBootstrapConfig({
    expectedWorkspaceRoot: workspacePath,
    noMirror: true,
    centralDir: path.join(resolvedOut, 'exports', baseCfg.directoryKey),
    stateDir: path.join(resolvedOut, '.state', baseCfg.projectIdentifier),
    allowedSourceRoots: [sourceRoot],
  });
}

function main() {
  const args = process.argv.slice(2);
  if (args.length === 0 || args.includes('--help')) {
    printHelp();
    process.exitCode = 0;
    return;
  }

  const defaultCfg = resolveBootstrapConfig({ noMirror: true });
  const sourceRoot = getArgValue(args, '--provider-source-root') || defaultCfg.allowedSourceRoots[0];
  const outputDir = getArgValue(args, '--output-dir');
  const dryRun = args.includes('--dry-run');

  if (args.includes('--list-workspaces')) {
    const report = listRegisteredWorkspaces({ providerSourceRoot: sourceRoot });
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
    process.exitCode = report.ok ? 0 : 1;
    return;
  }

  const targets = resolveTargets(args, sourceRoot);
  if (targets.length === 0) {
    process.stderr.write('Error: specify --workspace <dir> or --project-id <id>, or use --list-workspaces.\n');
    process.exitCode = 1;
    return;
  }

  if (args.includes('--list')) {
    const origins = targets.map((t) => {
      if (!t.workspacePath) {
        return {
          ok: false,
          sourceRef: t.sourceRef,
          projectId: t.missingProjectId,
          workspaceStatus: 'WORKSPACE_NOT_FOUND_IN_HISTORY',
          conversations: [],
        };
      }
      const cfg = buildInspectorConfig({ workspacePath: t.workspacePath, sourceRoot, outputDir });
      const registry = readRegistryReadOnly(cfg.stateDir);
      const disc = discoverProjectConversations({
        config: cfg,
        registry,
        allowUnreachableWorkspace: true,
      });
      return {
        ok: true,
        sourceRef: t.sourceRef,
        workspacePath: cfg.expectedWorkspaceRoot,
        canonicalWorkspaceRoot: disc.workspaceStatus === 'AVAILABLE' ? cfg.expectedWorkspaceRoot : null,
        projectId: cfg.projectIdentifier,
        workspaceStatus: disc.workspaceStatus,
        unreachableReason: disc.unreachableReason,
        matchConfidence: disc.matchConfidence,
        conversations: disc.conversations,
        limitations: disc.limitations,
      };
    });
    const output = origins.length === 1 ? origins[0] : { ok: origins.every((o) => o.ok), jointInvestigation: true, origins };
    process.stdout.write(`${JSON.stringify(output, null, 2)}\n`);
    process.exitCode = origins.every((o) => o.ok) ? 0 : 1;
    return;
  }

  if (args.includes('--inspect')) {
    const convId = getArgValue(args, '--inspect');
    if (!convId) {
      process.stderr.write('Usage: node bin/eh-inspect.mjs --workspace <dir> --inspect <conversationId>\n');
      process.exitCode = 1;
      return;
    }
    const origins = targets.map((t) => {
      if (!t.workspacePath) {
        return { ok: false, sourceRef: t.sourceRef, conversationId: convId, found: false };
      }
      const cfg = buildInspectorConfig({ workspacePath: t.workspacePath, sourceRoot, outputDir });
      const registry = readRegistryReadOnly(cfg.stateDir);
      const disc = discoverProjectConversations({
        config: cfg,
        registry,
        allowUnreachableWorkspace: true,
      });
      const match = disc.conversations.find((c) => c.conversationId === convId) || null;
      return {
        ok: Boolean(match),
        sourceRef: t.sourceRef,
        workspacePath: cfg.expectedWorkspaceRoot,
        projectId: cfg.projectIdentifier,
        workspaceStatus: disc.workspaceStatus,
        unreachableReason: disc.unreachableReason,
        matchConfidence: disc.matchConfidence,
        conversationId: convId,
        discovered: match,
      };
    });
    const output = origins.length === 1 ? origins[0] : { ok: origins.some((o) => o.ok), origins };
    process.stdout.write(`${JSON.stringify(output, null, 2)}\n`);
    process.exitCode = origins.some((o) => o.ok) ? 0 : 1;
    return;
  }

  if (args.includes('--export')) {
    const convId = getArgValue(args, '--export');
    if (!convId) {
      process.stderr.write('Usage: node bin/eh-inspect.mjs --workspace <dir> --export <conversationId> [--output-dir <dir>] [--dry-run]\n');
      process.exitCode = 1;
      return;
    }
    const t = targets[0];
    if (!t.workspacePath) {
      process.stdout.write(`${JSON.stringify({ ok: false, reason: 'WORKSPACE_NOT_FOUND_IN_HISTORY', sourceRef: t.sourceRef }, null, 2)}\n`);
      process.exitCode = 1;
      return;
    }
    const cfg = buildInspectorConfig({ workspacePath: t.workspacePath, sourceRoot, outputDir });
    const disc = discoverProjectConversations({
      config: cfg,
      registry: null,
      allowUnreachableWorkspace: true,
    });
    const result = runBootstrapPipeline({
      payload: {
        conversationId: convId,
        workspacePaths: [t.workspacePath],
        fullyIdle: true,
      },
      config: cfg,
      dryRun,
      requireTranscriptPath: false,
      allowUnreachableWorkspace: true,
      triggerReason: dryRun ? 'inspector-dry-run' : 'inspector-export',
    });
    process.stdout.write(
      `${JSON.stringify(
        {
          ...result,
          inspectorOrigin: {
            sourceRef: t.sourceRef,
            workspacePath: t.workspacePath,
            workspaceStatus: disc.workspaceStatus,
            unreachableReason: disc.unreachableReason,
            matchConfidence: disc.matchConfidence,
            mirrorDisabled: true,
          },
        },
        null,
        2,
      )}\n`,
    );
    process.exitCode = result.ok ? 0 : 1;
    return;
  }

  printHelp();
  process.exitCode = 1;
}

main();
