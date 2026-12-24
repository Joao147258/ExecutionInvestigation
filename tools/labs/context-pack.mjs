/**
 * @fileoverview Pacote de contexto estruturado do laboratório (`tools/labs/context-pack.mjs`).
 *
 * Suporta arquivos preparados manualmente pelo usuário (`laboratory.json`, `LAB.md`,
 * `AGENTS.md`, extras e `sbxenv.yaml` opcional), disponibilizando o contexto ao agente
 * sem sobrescrever os arquivos `AGENTS.md` / `GEMINI.md` próprios dos projetos clonados.
 */

import fs from 'node:fs';
import path from 'node:path';
import { assertConfinedPath, safeRealpath } from '../platform/index.mjs';
import { sanitizeValue } from '../execution-history/index.mjs';

/**
 * Prepara em memória o pacote de contexto do laboratório e os ponteiros não invasivos
 * para abertura em projetos consumidores.
 *
 * @param {{
 *   contextSpec?: { manifest?: string, labGuide?: string, agentsGuide?: string, sbxenv?: string, extra?: string[] },
 *   sourceDir?: string|null,
 *   openableProjects?: string[],
 *   sandboxRoot?: string
 * }} options
 */
export function prepareLabContextPack({
  contextSpec = {},
  sourceDir = null,
  openableProjects = [],
  sandboxRoot = '/workspace/.lab-context',
}) {
  const items = [];
  const warnings = [];
  const errors = [];

  const candidateFiles = [
    { key: 'manifest', rel: contextSpec.manifest || 'laboratory.json', required: false },
    { key: 'labGuide', rel: contextSpec.labGuide || 'LAB.md', required: false },
    { key: 'agentsGuide', rel: contextSpec.agentsGuide || 'AGENTS.md', required: false },
    { key: 'sbxenv', rel: contextSpec.sbxenv || null, required: false },
    ...(Array.isArray(contextSpec.extra) ? contextSpec.extra.map((r) => ({ key: 'extra', rel: r, required: true })) : []),
  ].filter((c) => typeof c.rel === 'string' && c.rel.trim().length > 0);

  if (sourceDir) {
    const realDir = safeRealpath(sourceDir);
    if (!realDir.real) {
      return {
        ok: false,
        status: 'BLOCKED',
        errors: [`CONTEXT_DIR_UNREACHABLE:${realDir.status}`],
        warnings,
        items,
        contextAddDir: sandboxRoot,
        projectPointers: [],
      };
    }

    for (const c of candidateFiles) {
      let confined;
      try {
        confined = assertConfinedPath(realDir.real, c.rel);
      } catch (err) {
        errors.push(`UNSAFE_CONTEXT_FILE:${c.rel}:${err.message}`);
        continue;
      }

      if (!fs.existsSync(confined)) {
        if (c.required) errors.push(`CONTEXT_FILE_MISSING:${c.rel}`);
        else warnings.push(`OPTIONAL_CONTEXT_FILE_ABSENT:${c.rel}`);
        continue;
      }

      const content = String(sanitizeValue(fs.readFileSync(confined, 'utf8'), { profile: 'external' }).sanitized);
      if (c.key === 'manifest') {
        try {
          JSON.parse(content);
        } catch (err) {
          errors.push(`INVALID_LABORATORY_JSON:${err.message}`);
          continue;
        }
      }

      items.push({
        key: c.key,
        sourceRel: c.rel,
        destPath: path.posix.join(sandboxRoot, path.basename(c.rel)),
        content,
      });
    }
  } else {
    warnings.push('NO_CONTEXT_DIR_CONFIGURED');
  }

  // Ponteiros não invasivos: nunca escrevem sobre AGENTS.md dos projetos clonados
  const projectPointers = openableProjects.map((proj) => ({
    project: proj,
    addDir: sandboxRoot,
    pointerFile: path.posix.join('/workspace/repos', proj, '.lab-context-pointer.md'),
    preservesProjectAgentsMd: true,
    pointerContent: [
      '# Ponteiro de Contexto do Laboratório',
      '',
      `Consulte o contexto completo do laboratório em \`${sandboxRoot}/LAB.md\` e \`${sandboxRoot}/AGENTS.md\`.`,
      'Este arquivo não substitui o `AGENTS.md` próprio deste projeto.',
      '',
    ].join('\n'),
  }));

  return {
    ok: errors.length === 0,
    status: errors.length === 0 ? 'PASS' : 'FAIL',
    contextAddDir: sandboxRoot,
    items,
    projectPointers,
    warnings,
    errors,
  };
}
