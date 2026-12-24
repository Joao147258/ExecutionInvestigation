/**
 * @fileoverview Sumário sanitizado de execuções do Execution History (`tools/labs/executions-summary.mjs`).
 *
 * Reutiliza `listRegisteredWorkspaces`, `discoverProjectConversations` e `readRegistryReadOnly`,
 * expondo apenas metadados operacionais (nunca transcripts completos nem prompts).
 */

import {
  discoverProjectConversations,
  listRegisteredWorkspaces,
  readRegistryReadOnly,
  resolveBootstrapConfig,
} from '../execution-history/index.mjs';

/**
 * Lista resumos de sessões registradas sem expor conteúdo de conversas.
 *
 * @param {{
 *   providerSourceRoot?: string|null,
 *   projectFilter?: string|null,
 *   environmentFilter?: string|null,
 *   statusFilter?: string|null,
 *   limit?: number
 * }} [options]
 */
export function listExecutionSummaries(options = {}) {
  const limit = Math.max(1, Math.min(200, Number(options.limit ?? 50)));
  const wsRes = listRegisteredWorkspaces({
    ...(options.providerSourceRoot ? { providerSourceRoot: options.providerSourceRoot } : {}),
  });

  const sessions = [];
  for (const ws of wsRes.workspaces || []) {
    if (options.projectFilter && !String(ws.workspacePath || '').includes(options.projectFilter)) {
      continue;
    }
    let cfg;
    try {
      cfg = resolveBootstrapConfig({
        expectedWorkspaceRoot: ws.workspacePath,
        ...(options.providerSourceRoot ? { allowedSourceRoots: [options.providerSourceRoot] } : {}),
      });
    } catch {
      continue;
    }

    const reg = readRegistryReadOnly(cfg.stateDir);
    const disc = discoverProjectConversations({ config: cfg, registry: reg });
    for (const conv of disc.conversations || []) {
      const regEntry = reg?.conversations?.[conv.conversationId] || null;
      const environment = String(cfg.projectIdentifier || '').endsWith('-ambiente') ? 'ambiente' : 'host';
      if (options.environmentFilter && options.environmentFilter !== environment) continue;
      if (options.statusFilter && options.statusFilter !== conv.status) continue;

      sessions.push({
        conversationId: conv.conversationId,
        projectIdentifier: cfg.projectIdentifier,
        environment,
        provider: cfg.provider,
        status: conv.status,
        startedAt: regEntry?.startedAt || (conv.firstPromptTs ? new Date(conv.firstPromptTs).toISOString() : null),
        lastActivityAt: regEntry?.lastActivityAt || (conv.lastPromptTs ? new Date(conv.lastPromptTs).toISOString() : null),
        turnsCount: regEntry?.turnsCount ?? null,
        isAuxiliary: Boolean(regEntry?.parentConversationId),
        muted: Boolean(conv.muted),
        sealed: Boolean(conv.sealed),
      });
    }
  }

  sessions.sort((a, b) => String(b.lastActivityAt || '').localeCompare(String(a.lastActivityAt || '')));
  return {
    ok: true,
    totalDiscovered: sessions.length,
    sessions: sessions.slice(0, limit),
    transcriptContentIncluded: false,
  };
}
