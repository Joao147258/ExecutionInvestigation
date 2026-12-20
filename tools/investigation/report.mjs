/**
 * @fileoverview Gerador de relatório estruturado de investigação (`tools/investigation/report.mjs`).
 *
 * Grava `evidence.json` e `investigation.md` exclusivamente em `outputDir`.
 */

import fs from 'node:fs';
import path from 'node:path';
import { sanitizeValue } from '../execution-history/index.mjs';
import { assertConfinedPath, assertExternalOutputDir, validateSafeSlug, writeFileAtomic } from '../platform/index.mjs';

/**
 * Grava relatório estruturado de investigação (`evidence.json` e `investigation.md`)
 * exclusivamente em `<outputDir>/<slug>/`, garantindo que o destino seja externo ao workspace.
 *
 * @param {{ evidence: object, outputDir: string, topic?: string, workspace?: string|null }} options
 * @returns {{ ok: boolean, outputDir: string, evidencePath: string, markdownPath: string }}
 * @throws {Error} Lança `OUTPUT_DIR_INSIDE_WORKSPACE`, `PATH_TRAVERSAL_BLOCKED` ou `SYMLINK_ESCAPE_BLOCKED`.
 */
export function writeInvestigationReport({ evidence, outputDir, topic = 'general', workspace = null }) {
  const wsTarget = workspace || evidence?.workspace?.path || null;
  const outRoot = wsTarget ? assertExternalOutputDir(wsTarget, outputDir) : path.resolve(outputDir);
  const safeEvidence = sanitizeValue(evidence, { profile: 'internal' }).sanitized;

  const safeSlug = validateSafeSlug(topic, 'general');
  const targetDir = assertConfinedPath(outRoot, safeSlug);
  fs.mkdirSync(targetDir, { recursive: true, mode: 0o700 });

  const evidencePath = assertConfinedPath(targetDir, 'evidence.json');
  const markdownPath = assertConfinedPath(targetDir, 'investigation.md');

  writeFileAtomic(evidencePath, `${JSON.stringify(safeEvidence, null, 2)}\n`, { mode: 0o600, dirMode: 0o700 });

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

  writeFileAtomic(markdownPath, md, { mode: 0o600, dirMode: 0o700 });

  return {
    ok: true,
    outputDir: targetDir,
    evidencePath,
    markdownPath,
  };
}
