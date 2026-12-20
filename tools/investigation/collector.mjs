/**
 * @fileoverview Coletor direcionado de evidências técnicas (`tools/investigation/collector.mjs`).
 *
 * Nunca grava arquivos dentro do workspace investigado.
 * Reaproveita `sanitizeValue` e consulta metadados de sessões existentes sem duplicar transcripts.
 */

import fs from 'node:fs';
import path from 'node:path';
import { discoverProjectConversations } from '../execution-history/adapters/antigravity/discovery.mjs';
import { resolveBootstrapConfig } from '../execution-history/config.mjs';
import { sanitizeValue } from '../execution-history/processing/sanitizer.mjs';
import { readRegistryReadOnly } from '../execution-history/storage/registry.mjs';
import { collectMachineInventory } from '../machine/inventory.mjs';
import { runProjectDoctor } from '../projects/doctor.mjs';
import { inspectGitState } from '../projects/worktree.mjs';

export function collectInvestigationEvidence({
  workspace,
  topic = 'general',
  providerSourceRoot = null,
  maxSessions = 10,
  homeDir = null,
}) {
  const resolved = path.resolve(workspace);
  if (!fs.existsSync(resolved)) {
    return {
      ok: false,
      status: 'BLOCKED',
      command: 'investigate collect',
      errors: [`WORKSPACE_NOT_FOUND:${resolved}`],
    };
  }

  const git = inspectGitState(resolved);
  const projectDoctor = runProjectDoctor({ target: resolved });
  const inventory = collectMachineInventory({ homeDir: homeDir || undefined });

  const cfgOpts = { expectedWorkspaceRoot: resolved, noMirror: true };
  if (providerSourceRoot) cfgOpts.allowedSourceRoots = [providerSourceRoot];
  const ehConfig = resolveBootstrapConfig(cfgOpts);
  const registry = readRegistryReadOnly(ehConfig.stateDir);
  const discovery = discoverProjectConversations({
    config: ehConfig,
    registry,
    allowUnreachableWorkspace: true,
  });

  const sessionPointers = (discovery.conversations || [])
    .slice(0, maxSessions)
    .map((c) => ({
      conversationId: c.conversationId,
      status: c.status,
      title: c.title || null,
      updatedAt: c.updatedAt || null,
      hasAnySource: Boolean(c.hasAnySource),
    }));

  const rawEvidence = {
    schemaVersion: '1.0',
    collectedAt: new Date().toISOString(),
    topic,
    workspace: {
      path: resolved,
      git,
      projectIdentifier: ehConfig.projectIdentifier,
    },
    machine: {
      os: inventory.os,
      runtimes: inventory.runtimes,
    },
    doctor: {
      ok: projectDoctor.ok,
      status: projectDoctor.status,
      warnings: projectDoctor.warnings,
      errors: projectDoctor.errors,
    },
    executionHistoryPointers: {
      workspaceStatus: discovery.workspaceStatus,
      totalDiscovered: (discovery.conversations || []).length,
      sessions: sessionPointers,
    },
  };

  const sanitized = sanitizeValue(rawEvidence, { profile: 'internal' }).sanitized;

  return {
    ok: true,
    status: 'PASS',
    command: 'investigate collect',
    data: sanitized,
    warnings: [],
    errors: [],
  };
}
