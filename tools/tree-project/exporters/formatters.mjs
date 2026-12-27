/**
 * @fileoverview Exportadores estruturais do TreeProject (`exporters/formatters.mjs`).
 *
 * Gera representações JSON, Texto em árvore e Markdown a partir do mesmo modelo normalizado.
 */

function buildChildrenIndex(nodes) {
  const byParent = new Map();
  for (const n of nodes) {
    if (!n.parentId) continue;
    const list = byParent.get(n.parentId) || [];
    list.push(n);
    byParent.set(n.parentId, list);
  }
  for (const list of byParent.values()) {
    list.sort((a, b) => {
      const aDir = a.type === 'directory' || a.type === 'project';
      const bDir = b.type === 'directory' || b.type === 'project';
      if (aDir !== bDir) return aDir ? -1 : 1;
      return a.name.localeCompare(b.name, 'en');
    });
  }
  return byParent;
}

function renderTreeLines(nodes, projectName) {
  const byParent = buildChildrenIndex(nodes);
  const lines = [`${projectName}/`];

  const visit = (parentId, prefix) => {
    const children = byParent.get(parentId) || [];
    children.forEach((child, idx) => {
      const isLast = idx === children.length - 1;
      const connector = isLast ? '└── ' : '├── ';
      const suffix = child.type === 'directory' ? '/' : '';
      const tag = child.gitStatus && child.gitStatus !== 'tracked' && child.gitStatus !== 'unknown'
        ? ` [${child.gitStatus}]`
        : '';
      lines.push(`${prefix}${connector}${child.name}${suffix}${tag}`);
      if (child.type === 'directory') {
        visit(child.id, `${prefix}${isLast ? '    ' : '│   '}`);
      }
    });
  };

  visit('node:root', '');
  return lines;
}

/**
 * Serializa o resultado do TreeProject em JSON formatado.
 *
 * @param {object} treeResult Resultado retornado por `scanProjectTree`.
 * @returns {string} JSON formatado.
 */
export function formatTreeJson(treeResult) {
  return `${JSON.stringify(treeResult, null, 2)}\n`;
}

/**
 * Renderiza o resultado do TreeProject como árvore textual para terminal.
 *
 * @param {object} treeResult Resultado retornado por `scanProjectTree`.
 * @returns {string} Representação textual em árvore.
 */
export function formatTreeText(treeResult) {
  if (!treeResult?.ok) {
    return `ERROR (${treeResult?.status || 'FAIL'}): ${(treeResult?.errors || []).join(', ')}\n`;
  }
  const treeLines = renderTreeLines(treeResult.nodes || [], treeResult.project?.name || 'project');
  const meta = [
    `# TreeProject (${treeResult.scope?.mode}, hash=${String(treeResult.structuralHash || '').slice(0, 12)}, nodes=${treeResult.summary?.totalNodes ?? 0})`,
    ...treeLines,
  ];
  if (treeResult.warnings?.length) {
    meta.push('', `Warnings: ${treeResult.warnings.join(', ')}`);
  }
  return `${meta.join('\n')}\n`;
}

/**
 * Renderiza o resultado do TreeProject em relatório Markdown.
 *
 * @param {object} treeResult Resultado retornado por `scanProjectTree`.
 * @returns {string} Documento Markdown estruturado.
 */
export function formatTreeMarkdown(treeResult) {
  if (!treeResult?.ok) {
    return `# TreeProject — Erro\n\n- **Status:** \`${treeResult?.status || 'FAIL'}\`\n- **Erros:** ${(treeResult?.errors || []).join(', ')}\n`;
  }

  const treeLines = renderTreeLines(treeResult.nodes || [], treeResult.project?.name || 'project');
  const rows = Object.entries(treeResult.summary?.byClassification || {})
    .sort(([a], [b]) => a.localeCompare(b, 'en'))
    .map(([cls, count]) => `| \`${cls}\` | ${count} |`);

  const out = [
    `# Mapa Estrutural — \`${treeResult.project?.name || 'project'}\``,
    '',
    `- **Modo:** \`${treeResult.scope?.mode}\``,
    `- **Escopo:** \`${treeResult.scope?.subpath || '.'}\``,
    `- **Revisão Git:** \`${treeResult.project?.branch || 'N/A'}@${treeResult.project?.head || 'N/A'}\``,
    `- **Identidade Estrutural (\`structuralHash\`):** \`${treeResult.structuralHash}\``,
    `- **Total de Nós:** ${treeResult.summary?.totalNodes ?? 0}`,
    '',
    '## Árvore Observada',
    '',
    '```text',
    ...treeLines,
    '```',
    '',
    '## Distribuição por Classificação',
    '',
    '| Classificação | Nós |',
    '| :--- | ---: |',
    ...rows,
    '',
  ];

  if (treeResult.warnings?.length) {
    out.push('## Avisos', '', ...treeResult.warnings.map((w) => `- \`${w}\``), '');
  }

  return out.join('\n');
}
