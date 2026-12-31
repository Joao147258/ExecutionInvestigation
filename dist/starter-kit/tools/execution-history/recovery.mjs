/**
 * @fileoverview Descoberta de pendências e recuperação retroativa controlada de históricos.
 *
 * Responsabilidade:
 * Identificar conversas do projeto ainda não exportadas, desatualizadas ou parciais
 * a partir das fontes autorizadas (`history.jsonl` + `brain/<id>/`) e executar
 * recuperação direcionada (dry-run por padrão; `apply: true` mediante autorização).
 *
 * Fundamento (§19, §41):
 * A recuperação retroativa nunca deve operar no escuro sobre todo o diretório pessoal
 * nem apagar versões válidas existentes. Primeiro gera um plano de recuperação em
 * modo somente leitura; ao aplicar, reexporta a partir das fontes originais confirmadas.
 *
 * @see ./adapters/antigravity/discovery.mjs
 * @see ./pipeline.mjs
 */

import { discoverProjectConversations } from './adapters/antigravity/discovery.mjs';
import { runBootstrapPipeline } from './pipeline.mjs';
import { readRegistryReadOnly } from './storage/registry.mjs';

/**
 * Planeja (`apply=false`) ou executa (`apply=true`) a recuperação de conversas do projeto.
 *
 * @param {{
 *   config: import('./config.mjs').BootstrapConfig,
 *   conversationId?: string|null,
 *   apply?: boolean
 * }} params
 */
export function recoverConversations({ config, conversationId = null, apply = false }) {
  const registry = readRegistryReadOnly(config.stateDir);
  const discovery = discoverProjectConversations({ config, registry });

  let targets = discovery.conversations.filter(
    (c) => c.status === 'UNEXPORTED' || c.status === 'OUTDATED' || c.status === 'PARTIAL',
  );

  if (conversationId) {
    const match = discovery.conversations.find((c) => c.conversationId === conversationId);
    if (!match) {
      return {
        mode: apply ? 'apply' : 'dry-run',
        ok: false,
        reason: `CONVERSATION_NOT_ASSOCIATED_OR_NOT_FOUND:${conversationId}`,
        plan: [],
        results: [],
      };
    }
    if (match.status === 'MUTED' || match.status === 'SEALED') {
      return {
        mode: apply ? 'apply' : 'dry-run',
        ok: false,
        reason: match.status === 'SEALED' ? 'CONVERSATION_SEALED' : 'CONVERSATION_MUTED',
        plan: [
          {
            conversationId: match.conversationId,
            currentStatus: match.status,
            action: match.status === 'SEALED' ? 'SKIP_SEALED' : 'SKIP_MUTED',
          },
        ],
        results: [],
      };
    }
    targets = [match];
  }

  const plan = targets.map((t) => ({
    conversationId: t.conversationId,
    ...(t.segmentNumber ? { segmentNumber: t.segmentNumber } : {}),
    currentStatus: t.status,
    hasAnySource: t.hasAnySource,
    hasFullTranscript: t.hasFullTranscript,
    action: t.hasAnySource ? 'RECOVER_FROM_PROVIDER_SOURCE' : 'SKIP_MISSING_SOURCE',
  }));

  if (!apply) {
    return {
      mode: 'dry-run',
      ok: true,
      plan,
      results: [],
    };
  }

  const results = [];
  let allOk = true;
  for (const item of plan) {
    if (item.action === 'SKIP_MISSING_SOURCE') {
      results.push({ conversationId: item.conversationId, ok: false, reason: 'MISSING_SOURCE' });
      allOk = false;
      continue;
    }
    const res = runBootstrapPipeline({
      payload: {
        conversationId: item.conversationId,
        workspacePaths: [config.expectedWorkspaceRoot],
        fullyIdle: true,
      },
      config,
      dryRun: false,
      requireTranscriptPath: false,
      exactLogicalSegment: Boolean(item.segmentNumber),
      triggerReason: 'retroactive-recovery',
    });
    if (!res.ok) allOk = false;
    results.push({
      conversationId: item.conversationId,
      ok: res.ok,
      exportAttempt: res.states?.exportAttempt || 'FAILED',
      canonicalRelativePath: res.persistence?.canonicalRelativePath || null,
      reason: res.reason || null,
    });
  }

  return {
    mode: 'apply',
    ok: allOk,
    plan,
    results,
  };
}
