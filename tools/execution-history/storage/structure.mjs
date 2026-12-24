/**
 * @fileoverview Estrutura canônica de caminhos e confinamento de destinos de histórico.
 *
 * Responsabilidade:
 * Resolver caminhos canônicos no layout:
 * `sessions/YYYY/MM/DD/<DirectoryKey>_YYYY-MM-DD_<shortId>.md`
 * mantendo exatamente um arquivo Markdown por conversa raiz, estável entre turnos
 * e passagens de meia-noite, expandindo o prefixo do ID em caso de colisão.
 *
 * Fundamento (§11–§12):
 * O diretório da central já pertence ao projeto `ExecutionHistory/ExecutionHistory/`.
 * Não deve existir camada redundante `projects/<hash>/` nem arquivos fragmentados
 * `v0001-<hash>.md` como interface principal de consumo.
 *
 * @see ../processing/temporal.mjs
 * @see ./registry.mjs
 */

import path from 'node:path';
import { isInsideDir } from '../contracts/types.mjs';
import { buildCanonicalFileName, FALLBACK_SLUG } from '../presentation/naming.mjs';
import { resolveCanonicalDateParts } from '../processing/temporal.mjs';

/**
 * Resolve e confina um caminho relativo dentro de `baseDir`, bloqueando travessia (`..`).
 *
 * @param {string} baseDir Diretório base autorizado.
 * @param {string} relativePath Caminho relativo candidato.
 * @returns {string} Caminho absoluto confinado.
 */
export function resolveConfinedPath(baseDir, relativePath) {
  if (typeof relativePath !== 'string' || relativePath.includes('\0') || path.isAbsolute(relativePath)) {
    throw new Error(`UNSAFE_RELATIVE_PATH:${relativePath}`);
  }
  const absBase = path.resolve(baseDir);
  const resolved = path.resolve(absBase, relativePath);
  if (!isInsideDir(resolved, absBase)) {
    throw new Error(`PATH_TRAVERSAL_BLOCKED:${relativePath}`);
  }
  return resolved;
}

/**
 * Calcula o caminho relativo canônico (`sessions/YYYY/MM/DD/{data}_{horario}_{projeto}_{titulo}_{id}.md`)
 * evitando colisões de prefixo curto contra conversas já registradas e preservando
 * caminhos já estabilizados (a menos que `forceRename` seja explicitamente solicitado).
 *
 * @param {{
 *   directoryKey: string,
 *   projectIdentifier?: string,
 *   conversationId: string,
 *   startedAt: string|number|null|undefined,
 *   timezone: string,
 *   titleSlug?: string,
 *   existingConversations?: Record<string, any>,
 *   forceRename?: boolean
 * }} params
 */
export function resolveCanonicalSessionRelPath({
  directoryKey,
  projectIdentifier,
  conversationId,
  startedAt,
  timezone,
  titleSlug = FALLBACK_SLUG,
  existingConversations = {},
  forceRename = false,
}) {
  // Se a conversa já possui caminho canônico estável registrado, preservá-lo sempre (salvo renomeação explícita).
  const existing = existingConversations[conversationId];
  if (!forceRename && existing?.canonicalRelativePath) {
    return {
      relativePath: existing.canonicalRelativePath,
      dateParts: resolveCanonicalDateParts(existing.startedAt ?? startedAt, timezone),
      preservedExistingPath: true,
    };
  }

  const dateParts = resolveCanonicalDateParts(startedAt, timezone);
  const usedPathsByOthers = new Set();
  for (const [otherId, entry] of Object.entries(existingConversations)) {
    if (otherId !== conversationId && entry?.canonicalRelativePath) {
      usedPathsByOthers.add(entry.canonicalRelativePath);
    }
  }

  const projKey = projectIdentifier || directoryKey || 'project';
  const cleanId = String(conversationId).replace(/[^a-zA-Z0-9._-]/g, '');
  let prefixLen = Math.min(8, cleanId.length);
  let relativePath = '';

  while (prefixLen <= cleanId.length) {
    const shortId = cleanId.slice(0, prefixLen);
    const fileName = buildCanonicalFileName({
      dateParts,
      projectIdentifier: projKey,
      titleSlug,
      shortId,
    });
    const candidate = path.posix.join(
      'sessions',
      dateParts.year,
      dateParts.month,
      dateParts.day,
      fileName,
    );
    if (!usedPathsByOthers.has(candidate)) {
      relativePath = candidate;
      break;
    }
    prefixLen += 4;
  }

  if (!relativePath) {
    const fileName = buildCanonicalFileName({
      dateParts,
      projectIdentifier: projKey,
      titleSlug,
      shortId: cleanId,
    });
    relativePath = path.posix.join(
      'sessions',
      dateParts.year,
      dateParts.month,
      dateParts.day,
      fileName,
    );
  }

  return {
    relativePath,
    dateParts,
    preservedExistingPath: false,
  };
}

/**
 * Calcula o caminho relativo imutável para um snapshot de corte diário:
 * `cuts/YYYY/MM/DD/{data}_{horario}_{projeto}_{titulo}_{id}_corte-NN.md`
 *
 * @param {{
 *   directoryKey: string,
 *   projectIdentifier?: string,
 *   conversationId: string,
 *   cutAt?: string|number|null,
 *   timezone: string,
 *   titleSlug?: string,
 *   cutNumber: number,
 *   existingCutPaths?: string[]
 * }} params
 */
export function resolveCanonicalCutRelPath({
  directoryKey,
  projectIdentifier,
  conversationId,
  cutAt,
  timezone,
  titleSlug = FALLBACK_SLUG,
  cutNumber = 1,
  existingCutPaths = [],
}) {
  const dateParts = resolveCanonicalDateParts(cutAt, timezone);
  const projKey = projectIdentifier || directoryKey || 'project';
  const cleanId = String(conversationId).replace(/[^a-zA-Z0-9._-]/g, '');
  const used = new Set(existingCutPaths);
  const paddedCut = String(Math.max(1, Number(cutNumber) || 1)).padStart(2, '0');

  let prefixLen = Math.min(8, cleanId.length);
  while (prefixLen <= cleanId.length) {
    const shortId = cleanId.slice(0, prefixLen);
    const baseName = buildCanonicalFileName({
      dateParts,
      projectIdentifier: projKey,
      titleSlug,
      shortId,
    }).replace(/\.md$/i, '');
    const candidate = path.posix.join(
      'cuts',
      dateParts.year,
      dateParts.month,
      dateParts.day,
      `${baseName}_corte-${paddedCut}.md`,
    );
    if (!used.has(candidate)) {
      return { relativePath: candidate, dateParts, cutNumber: Number(paddedCut) };
    }
    prefixLen += 4;
  }

  const baseName = buildCanonicalFileName({
    dateParts,
    projectIdentifier: projKey,
    titleSlug,
    shortId: cleanId,
  }).replace(/\.md$/i, '');
  let suffix = Number(paddedCut);
  while (true) {
    const candidate = path.posix.join(
      'cuts',
      dateParts.year,
      dateParts.month,
      dateParts.day,
      `${baseName}_corte-${String(suffix).padStart(2, '0')}.md`,
    );
    if (!used.has(candidate)) {
      return { relativePath: candidate, dateParts, cutNumber: suffix };
    }
    suffix += 1;
  }
}

/**
 * Retorna os caminhos internos de snapshot JSON e registro de auditoria no `stateDir`.
 */
export function getInternalSnapshotPath(stateDir, conversationId) {
  return resolveConfinedPath(stateDir, path.posix.join('snapshots', `${conversationId}.json`));
}
