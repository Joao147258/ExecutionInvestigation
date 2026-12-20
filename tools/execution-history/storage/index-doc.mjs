/**
 * @fileoverview Geração e verificação determinística do índice navegável do projeto (`index.md`).
 *
 * Responsabilidade:
 * Construir `index.md` na raiz da central privada e do espelho local exclusivamente
 * a partir dos metadados do `registry.json`, sem carregar os arquivos individuais
 * de histórico, permitindo localizar conversas por título, data, turnos e estado.
 *
 * Fundamento (§29):
 * - O índice é uma visão derivada determinística, nunca uma nova fonte de autoridade.
 * - Ordenação consistente por `lastDirectHumanActivityAt` decrescente.
 * - Verificável independentemente contra o estado atual do registry.
 *
 * @see ./registry.mjs
 * @see ../processing/temporal.mjs
 */

import fs from 'node:fs';
import { containsUnredactedSecret } from '../processing/sanitizer.mjs';
import { formatLocalTimestamp, parseTimestamp } from '../processing/temporal.mjs';

function escapeTableCell(value) {
  return String(value ?? '').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ').trim();
}

/**
 * Ordena conversas elegíveis para o índice priorizando a última interação humana direta.
 *
 * @param {any} registry
 * @returns {any[]}
 */
export function selectIndexConversations(registry) {
  const items = [];
  for (const conv of Object.values(registry?.conversations || {})) {
    if (!conv || !conv.canonicalRelativePath) continue;
    if (conv.isDelegated === true) continue;
    const directMs = parseTimestamp(conv.lastDirectHumanActivityAt)?.getTime() ?? null;
    const startMs = parseTimestamp(conv.startedAt)?.getTime() ?? 0;
    items.push({
      conv,
      sortMs: directMs !== null ? directMs : startMs,
    });
  }

  items.sort((a, b) => {
    if (b.sortMs !== a.sortMs) return b.sortMs - a.sortMs;
    return String(a.conv.conversationId).localeCompare(String(b.conv.conversationId));
  });

  return items.map((i) => i.conv);
}

/**
 * Renderiza o conteúdo Markdown completo de `index.md` a partir do `registry.json`.
 *
 * @param {any} registry
 * @param {import('../config.mjs').BootstrapConfig} config
 * @returns {string}
 */
export function renderProjectIndexMarkdown(registry, config) {
  const tz = config?.timezone || 'America/Sao_Paulo';
  const projectName = config?.projectName || registry?.projectName || 'Project';
  const provider = config?.provider || registry?.provider || 'antigravity';
  const conversations = selectIndexConversations(registry);

  const lines = [
    `# Índice de históricos — ${projectName}`,
    '',
    '> **Visão derivada:** Este índice é gerado deterministicamente a partir do `registry.json` do projeto. Não constitui fonte de autoridade nem substitui os históricos canônicos.',
    '',
    `- **Projeto:** \`${projectName}\` (\`${config?.projectIdentifier || registry?.projectIdentifier || 'unknown'}\`)`,
    `- **Fuso horário:** \`${tz}\``,
    `- **Conversas indexadas:** ${conversations.length}`,
    `- **Conversa mais recente (\`latest.md\`):** ${registry?.latestConversationId ? `\`${registry.latestConversationId}\` ([latest.md](latest.md))` : 'Nenhuma'}`,
    '',
    '## Conversas',
    '',
  ];

  if (conversations.length === 0) {
    lines.push('- Nenhuma conversa exportada até o momento.');
  } else {
    lines.push(
      '| Início | Título | Provedor | Última interação humana | Turnos | Estado | Coleta | Histórico |',
      '|---|---|---|---|---:|---|---|---|',
    );
    for (const conv of conversations) {
      const startFmt = formatLocalTimestamp(conv.startedAt, tz);
      const humanFmt = formatLocalTimestamp(conv.lastDirectHumanActivityAt, tz);
      const startStr = startFmt.valid ? startFmt.displayDateTime : 'desconhecido';
      const humanStr = humanFmt.valid ? humanFmt.displayDateTime : 'desconhecida';
      const titleStr = escapeTableCell(conv.title || 'Conversa sem título');
      const turnsStr = typeof conv.turnsCount === 'number' ? String(conv.turnsCount) : '—';
      const stateStr = escapeTableCell(conv.operationalState || 'UNKNOWN');
      const colStr = escapeTableCell(conv.collectionStatus || 'UNKNOWN');
      const linkStr = `[Abrir](${conv.canonicalRelativePath})`;

      lines.push(
        `| ${startStr} | ${titleStr} | \`${provider}\` | ${humanStr} | ${turnsStr} | \`${stateStr}\` | \`${colStr}\` | ${linkStr} |`,
      );
    }
  }

  return `${lines.join('\n')}\n`;
}

/**
 * Verifica se o `index.md` existente corresponde exatamente ao índice determinístico
 * derivado do `registry.json` e está livre de segredos não redigidos.
 *
 * @param {string} indexPathOrContent
 * @param {any} registry
 * @param {import('../config.mjs').BootstrapConfig} config
 * @param {{ isRawContent?: boolean }} [options]
 * @returns {{ ok: boolean, errors: string[] }}
 */
export function verifyProjectIndex(indexPathOrContent, registry, config, options = {}) {
  const errors = [];
  let actual;
  if (options.isRawContent) {
    actual = String(indexPathOrContent ?? '');
  } else {
    if (!fs.existsSync(indexPathOrContent)) {
      return { ok: false, errors: ['INDEX_MD_MISSING'] };
    }
    actual = fs.readFileSync(indexPathOrContent, 'utf8');
  }

  if (containsUnredactedSecret(actual)) {
    errors.push('INDEX_MD_CONTAINS_UNREDACTED_SECRET');
  }

  const expected = renderProjectIndexMarkdown(registry, config);
  if (actual !== expected) {
    errors.push('INDEX_MD_OUTDATED_OR_DIVERGENT');
  }

  return { ok: errors.length === 0, errors };
}
