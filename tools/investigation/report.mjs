/**
 * @fileoverview Gerador de relatório estruturado de investigação (`tools/investigation/report.mjs`).
 *
 * Grava `evidence.json` e `investigation.md` exclusivamente em `outputDir`.
 */

import fs from 'node:fs';
import path from 'node:path';
import { sanitizeValue } from '../execution-history/processing/sanitizer.mjs';

export function writeInvestigationReport({ evidence, outputDir, topic = 'general' }) {
  const outRoot = path.resolve(outputDir);
  const safeEvidence = sanitizeValue(evidence, { profile: 'internal' }).sanitized;

  const safeSlug = String(topic || 'general')
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'general';

  const targetDir = path.join(outRoot, safeSlug);
  fs.mkdirSync(targetDir, { recursive: true, mode: 0o700 });

  const evidencePath = path.join(targetDir, 'evidence.json');
  const markdownPath = path.join(targetDir, 'investigation.md');

  fs.writeFileSync(evidencePath, `${JSON.stringify(safeEvidence, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 });

  const sessions = safeEvidence.executionHistoryPointers?.sessions || [];
  const sessionLines = sessions.length > 0
    ? sessions.map((s) => `- \`${s.conversationId}\` (${s.status}) ${s.title ? `— ${s.title}` : ''}`).join('\n')
    : '- Nenhuma sessão encontrada para este workspace.';

  const md = `# Investigação Técnica — ${safeSlug}

- **Data da coleta:** ${safeEvidence.collectedAt}
- **Workspace:** \`${safeEvidence.workspace?.path}\`
- **Git:** branch \`${safeEvidence.workspace?.git?.branch || 'N/A'}\` | worktree: \`${Boolean(safeEvidence.workspace?.git?.isWorktree)}\` | dirty: \`${Boolean(safeEvidence.workspace?.git?.dirty)}\`
- **Doctor:** \`${safeEvidence.doctor?.status}\` (warnings: ${safeEvidence.doctor?.warnings?.length || 0}, errors: ${safeEvidence.doctor?.errors?.length || 0})

## 1. Evidências Observadas

- Artefato estruturado: [evidence.json](./evidence.json)
- Runtimes: Node \`${safeEvidence.machine?.runtimes?.node?.version}\`, Git \`${safeEvidence.machine?.runtimes?.git?.version || 'N/A'}\`, Docker \`${safeEvidence.machine?.runtimes?.docker?.version || 'N/A'}\`
- Ponteiros de sessões anteriores (Execution History — sem duplicação de transcripts):
${sessionLines}

## 2. Hipóteses

- *(Registre aqui as hipóteses testáveis com base nas evidências acima)*

## 3. Passos de Reprodução

- *(Descreva o comando mínimo reproduzível e pré-condições)*

## 4. Verificação Final

- *(Registre comandos executados, exit codes e status após correção)*
`;

  fs.writeFileSync(markdownPath, md, { encoding: 'utf8', mode: 0o600 });

  return {
    ok: true,
    outputDir: targetDir,
    evidencePath,
    markdownPath,
  };
}
