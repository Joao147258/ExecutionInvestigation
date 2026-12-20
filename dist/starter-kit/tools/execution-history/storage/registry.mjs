/**
 * @fileoverview Gerenciamento do registry, proteção contra regressões, persistência e `latest.md`.
 *
 * Responsabilidade:
 * Manter o registry v2 no `stateDir`, detectar colisões de identidade, proteger versões
 * mais completas contra regressões silenciosas, gravar central -> espelho -> registry
 * e atualizar `latest.md` com o conteúdo integral da conversa elegível com atividade
 * humana direta mais recente.
 *
 * Fundamento (§13, §34, §39):
 * - Um espelho nunca é autoridade; a central é gravada e verificada antes do espelho.
 * - O modo de leitura do registry nunca cria ou modifica arquivos.
 * - `latest.md` contém o histórico Markdown integral, não um ponteiro/stub.
 *
 * @see ./atomic.mjs
 * @see ./locks.mjs
 * @see ./structure.mjs
 */

import fs from 'node:fs';
import path from 'node:path';
import { verifyMarkdownStructure } from '../export/markdown.mjs';
import { resolveConversationTitle, TITLE_SOURCES } from '../presentation/naming.mjs';
import { parseTimestamp } from '../processing/temporal.mjs';
import { atomicWriteFile, canonicalStringify, readJsonIfExists, sha256Hex } from './atomic.mjs';
import { renderProjectIndexMarkdown } from './index-doc.mjs';
import { withLock } from './locks.mjs';
import { getInternalSnapshotPath, resolveCanonicalSessionRelPath, resolveConfinedPath } from './structure.mjs';

export function getRegistryFilePath(stateDir) {
  return path.join(stateDir, 'registry.json');
}

/**
 * Lê o registry atual em modo estritamente somente leitura.
 *
 * @param {string} stateDir
 */
export function readRegistryReadOnly(stateDir) {
  const regPath = getRegistryFilePath(stateDir);
  return readJsonIfExists(regPath);
}

/**
 * Avalia se uma nova exportação representa regressão inaceitável sobre a versão anterior (§39).
 *
 * @param {any} previousEntry
 * @param {{ integralSource: boolean, eventsCount: number, collectionStatus: string }} nextMeta
 */
export function checkRegressionGuard(previousEntry, nextMeta) {
  if (!previousEntry) return { regressed: false, reason: null };

  // Não rebaixar fonte integral para fallback truncado.
  if (previousEntry.integralSource === true && nextMeta.integralSource === false) {
    return {
      regressed: true,
      reason: 'REGRESSION_BLOCKED:INTEGRAL_DOWNGRADED_TO_TRUNCATED',
    };
  }

  // Não substituir uma coleta COMPLETE por uma coleta PARTIAL com menos eventos.
  if (
    previousEntry.collectionStatus === 'COMPLETE' &&
    nextMeta.collectionStatus === 'PARTIAL' &&
    nextMeta.eventsCount < (previousEntry.eventsCount || 0)
  ) {
    return {
      regressed: true,
      reason: 'REGRESSION_BLOCKED:COMPLETE_DOWNGRADED_TO_PARTIAL_FEWER_EVENTS',
    };
  }

  return { regressed: false, reason: null };
}

/**
 * Seleciona a conversa elegível com a interação humana direta mais recente (§13).
 * Exclui sessões delegadas e conversas marcadas com `excludeFromLatest: true`.
 *
 * @param {any} registry
 * @returns {any|null}
 */
export function selectLatestConversation(registry) {
  const candidates = [];
  for (const conv of Object.values(registry?.conversations || {})) {
    if (!conv || !conv.canonicalRelativePath) continue;
    if (conv.isDelegated === true) continue;
    if (conv.excludeFromLatest === true) continue;
    const directMs = parseTimestamp(conv.lastDirectHumanActivityAt)?.getTime() ?? null;
    const fallbackMs = parseTimestamp(conv.startedAt)?.getTime() ?? 0;
    const score = directMs !== null ? directMs : fallbackMs;
    candidates.push({ conv, score, hasDirect: directMs !== null });
  }

  if (candidates.length === 0) return null;
  candidates.sort((a, b) => {
    if (a.hasDirect !== b.hasDirect) return a.hasDirect ? -1 : 1;
    if (b.score !== a.score) return b.score - a.score;
    return String(a.conv.conversationId).localeCompare(String(b.conv.conversationId));
  });
  return candidates[0].conv;
}

/**
 * Persiste o histórico canônico (um arquivo `.md` por conversa raiz), snapshot JSON interno,
 * espelho local, registry v2 e `latest.md` integral sob coordenação de locks.
 */
export function persistCanonicalHistory({
  config,
  record,
  markdownContent,
  faultInjection = {},
}) {
  const conversationId = record.identity.conversationId;
  const contentHash = record.contentHash;

  return withLock(config.stateDir, `conv-${conversationId}`, () =>
    withLock(config.stateDir, 'registry', () => {
      const regPath = getRegistryFilePath(config.stateDir);
      const existingReg = readJsonIfExists(regPath);

      if (
        existingReg &&
        existingReg.canonicalWorkspaceRoot &&
        existingReg.canonicalWorkspaceRoot !== record.identity.canonicalWorkspaceRoot
      ) {
        throw new Error(
          `IDENTITY_COLLISION_DETECTED:${existingReg.canonicalWorkspaceRoot}_VS_${record.identity.canonicalWorkspaceRoot}`,
        );
      }

      const registry = existingReg || {
        schemaVersion: '2.0',
        projectName: config.projectName,
        projectIdentifier: config.projectIdentifier,
        directoryKey: config.directoryKey,
        projectId: record.identity.projectId,
        canonicalWorkspaceRoot: record.identity.canonicalWorkspaceRoot,
        provider: config.provider,
        latestConversationId: null,
        conversations: {},
      };

      const prevEntry = registry.conversations[conversationId] || null;
      const regression = checkRegressionGuard(prevEntry, {
        integralSource: record.integralSource,
        eventsCount: record.events.length,
        collectionStatus: record.states.collection,
      });
      if (regression.regressed) {
        return {
          exportAttempt: 'PRESERVED_PREVIOUS',
          persistedVersion: prevEntry ? 'VALID' : 'ABSENT',
          mirrorStatus: 'SYNCED',
          registryStatus: 'VALID',
          latestStatus: 'VALID',
          reason: regression.reason,
          canonicalRelativePath: prevEntry?.canonicalRelativePath || null,
          contentHash: prevEntry?.contentHash || null,
        };
      }

      const pathInfo = resolveCanonicalSessionRelPath({
        directoryKey: config.directoryKey,
        projectIdentifier: config.projectIdentifier,
        conversationId,
        startedAt: record.startedAt,
        timezone: config.timezone,
        titleSlug: record.titleMeta?.slug,
        existingConversations: registry.conversations,
      });

      const mirrorEnabled = Boolean(config.mirrorDir);
      const centralMdPath = resolveConfinedPath(config.centralDir, pathInfo.relativePath);
      const mirrorMdPath = mirrorEnabled ? resolveConfinedPath(config.mirrorDir, pathInfo.relativePath) : null;
      const internalSnapPath = getInternalSnapshotPath(config.stateDir, conversationId);
      const physicalHash = sha256Hex(markdownContent);
      const targetDocVer = record.documentFormatVersion || '2.0';
      const prevDocVer = prevEntry?.documentFormatVersion || '1.0';

      // Verificação real de idempotência: além do hash no registry, exige mesma versão de formato, arquivo físico íntegro em central e espelho (se ativo), e index.md presente.
      if (
        prevEntry &&
        prevEntry.contentHash === contentHash &&
        prevDocVer === targetDocVer &&
        fs.existsSync(centralMdPath) &&
        sha256Hex(fs.readFileSync(centralMdPath, 'utf8')) === prevEntry.physicalHash
      ) {
        const centralStruct = verifyMarkdownStructure(centralMdPath, {
          conversationId,
          contentHash,
        });
        const mirrorOk = !mirrorEnabled || (
          fs.existsSync(mirrorMdPath) &&
          sha256Hex(fs.readFileSync(mirrorMdPath, 'utf8')) === prevEntry.physicalHash
        );
        const indexOk =
          fs.existsSync(path.join(config.centralDir, 'index.md')) &&
          (!mirrorEnabled || fs.existsSync(path.join(config.mirrorDir, 'index.md')));

        if (centralStruct.ok && mirrorOk && indexOk) {
          return {
            exportAttempt: 'UNCHANGED',
            persistedVersion: 'VALID',
            mirrorStatus: mirrorEnabled ? 'SYNCED' : 'NOT_APPLICABLE',
            registryStatus: 'VALID',
            latestStatus: 'VALID',
            canonicalRelativePath: pathInfo.relativePath,
            centralMdPath,
            mirrorMdPath,
            contentHash,
            physicalHash: prevEntry.physicalHash,
          };
        }
      }

      // Valida Markdown em memória antes de tocar no disco.
      const preCheck = verifyMarkdownStructure(markdownContent, {
        isRawContent: true,
        conversationId,
        contentHash,
      });
      if (!preCheck.ok) {
        throw new Error(`MARKDOWN_PRECHECK_FAILED:${preCheck.errors.join(',')}`);
      }

      // 1. Grava central Markdown + snapshot JSON interno atomicamente.
      atomicWriteFile(centralMdPath, markdownContent, 0o600);
      const snapshotEnvelope = {
        schemaVersion: '2.0',
        projectId: record.identity.projectId,
        conversationId,
        canonicalRelativePath: pathInfo.relativePath,
        contentHash,
        physicalHash,
        recordedAt: new Date().toISOString(),
        record,
      };
      atomicWriteFile(internalSnapPath, JSON.stringify(snapshotEnvelope, null, 2), 0o600);

      if (faultInjection.failAfterCentralWrite) {
        throw new Error('INJECTED_FAULT:AFTER_CENTRAL_WRITE');
      }

      // 2. Sincroniza espelho local (apenas se habilitado).
      if (mirrorEnabled && mirrorMdPath) {
        atomicWriteFile(mirrorMdPath, markdownContent, 0o600);
      }

      if (faultInjection.failBeforeRegistryUpdate) {
        throw new Error('INJECTED_FAULT:BEFORE_REGISTRY_UPDATE');
      }

      // 3. Atualiza registry v2 no stateDir.
      const nextEntry = {
        conversationId,
        delegatedSessionIds: record.sessions.filter((s) => s.depth > 0).map((s) => s.sessionId),
        canonicalRelativePath: pathInfo.relativePath,
        title: prevEntry?.titleSource === TITLE_SOURCES.USER_DEFINED ? prevEntry.title : (record.titleMeta?.title || 'Conversa sem título'),
        titleSource: prevEntry?.titleSource === TITLE_SOURCES.USER_DEFINED ? prevEntry.titleSource : (record.titleMeta?.titleSource || TITLE_SOURCES.FALLBACK),
        titleSlug: prevEntry?.titleSource === TITLE_SOURCES.USER_DEFINED ? prevEntry.titleSlug : (record.titleMeta?.slug || 'conversa-sem-titulo'),
        documentFormatVersion: targetDocVer,
        namingVersion: record.namingVersion || '2.0',
        turnsCount: record.turnsCount ?? null,
        startedAt: record.startedAt,
        lastActivityAt: record.lastActivityAt,
        lastDirectHumanActivityAt: record.lastDirectHumanActivityAt,
        lastExportedAt: new Date().toISOString(),
        operationalState: record.states.task,
        collectionStatus: record.states.collection,
        persistedVersion: 'VALID',
        integralSource: record.integralSource,
        contentHash,
        physicalHash,
        eventsCount: record.events.length,
        mirrorStatus: 'SYNCED',
        pendingTaskIds: record.pendingTaskIds || [],
        excludeFromLatest: Boolean(record.excludeFromLatest),
        isDelegated: false,
        limitations: record.limitations || [],
      };
      registry.conversations[conversationId] = nextEntry;

      // Atualiza índice de parentesco para resolução ascendente futura.
      registry.parentIndex = registry.parentIndex || {};
      for (const edge of record.hierarchyEdges || []) {
        registry.parentIndex[edge.childId] = edge.parentId;
      }

      const selectedLatest = selectLatestConversation(registry);
      registry.latestConversationId = selectedLatest?.conversationId || null;
      atomicWriteFile(regPath, JSON.stringify(registry, null, 2), 0o600);

      // 3.1 Atualiza índice navegável index.md na central e no espelho (se ativo).
      const indexContent = renderProjectIndexMarkdown(registry, config);
      atomicWriteFile(path.join(config.centralDir, 'index.md'), indexContent, 0o600);
      if (mirrorEnabled) {
        atomicWriteFile(path.join(config.mirrorDir, 'index.md'), indexContent, 0o600);
      }

      if (faultInjection.failBeforeLatestUpdate) {
        throw new Error('INJECTED_FAULT:BEFORE_LATEST_UPDATE');
      }

      // 4. Grava latest.md integral na raiz da central e do espelho (se ativo).
      if (selectedLatest) {
        const latestSourceCentral = resolveConfinedPath(config.centralDir, selectedLatest.canonicalRelativePath);
        const latestContent = fs.existsSync(latestSourceCentral)
          ? fs.readFileSync(latestSourceCentral, 'utf8')
          : markdownContent;

        atomicWriteFile(path.join(config.centralDir, 'latest.md'), latestContent, 0o600);
        if (mirrorEnabled) {
          atomicWriteFile(path.join(config.mirrorDir, 'latest.md'), latestContent, 0o600);
        }
      }

      return {
        exportAttempt: 'WRITTEN',
        persistedVersion: 'VALID',
        mirrorStatus: mirrorEnabled ? 'SYNCED' : 'NOT_APPLICABLE',
        registryStatus: 'VALID',
        latestStatus: 'VALID',
        canonicalRelativePath: pathInfo.relativePath,
        centralMdPath,
        mirrorMdPath,
        internalSnapPath,
        contentHash,
        physicalHash,
      };
    }),
  );
}

/**
 * Executa renomeação controlada e rastreável de uma conversa já registrada (§26).
 * Em `apply: false` (padrão), retorna apenas o plano de renomeação sem modificar disco.
 *
 * @param {{
 *   config: import('../config.mjs').BootstrapConfig,
 *   conversationId: string,
 *   newTitle: string,
 *   apply?: boolean
 * }} params
 */
export function renameConversationHistory({ config, conversationId, newTitle, apply = false }) {
  const titleMeta = resolveConversationTitle({ userDefinedTitle: newTitle });
  if (titleMeta.titleSource === TITLE_SOURCES.FALLBACK) {
    return {
      ok: false,
      mode: apply ? 'apply' : 'dry-run',
      reason: 'INVALID_OR_UNSAFE_TITLE',
    };
  }

  const run = () => {
    const regPath = getRegistryFilePath(config.stateDir);
    const registry = readJsonIfExists(regPath);
    if (!registry || !registry.conversations?.[conversationId]) {
      return {
        ok: false,
        mode: apply ? 'apply' : 'dry-run',
        reason: `CONVERSATION_NOT_FOUND:${conversationId}`,
      };
    }

    const entry = registry.conversations[conversationId];
    const nextPathInfo = resolveCanonicalSessionRelPath({
      directoryKey: config.directoryKey,
      projectIdentifier: config.projectIdentifier,
      conversationId,
      startedAt: entry.startedAt,
      timezone: config.timezone,
      titleSlug: titleMeta.slug,
      existingConversations: registry.conversations,
      forceRename: true,
    });

    const oldRelPath = entry.canonicalRelativePath;
    const newRelPath = nextPathInfo.relativePath;

    if (!apply) {
      return {
        ok: true,
        mode: 'dry-run',
        conversationId,
        previousTitle: entry.title || null,
        nextTitle: titleMeta.title,
        nextSlug: titleMeta.slug,
        oldRelativePath: oldRelPath,
        newRelativePath: newRelPath,
      };
    }

    const mirrorEnabled = Boolean(config.mirrorDir);
    const oldCentral = resolveConfinedPath(config.centralDir, oldRelPath);
    const oldMirror = mirrorEnabled ? resolveConfinedPath(config.mirrorDir, oldRelPath) : null;
    const newCentral = resolveConfinedPath(config.centralDir, newRelPath);
    const newMirror = mirrorEnabled ? resolveConfinedPath(config.mirrorDir, newRelPath) : null;

    if (!fs.existsSync(oldCentral)) {
      return { ok: false, mode: 'apply', reason: 'CENTRAL_SOURCE_MISSING' };
    }

    const content = fs.readFileSync(oldCentral, 'utf8');
    if (newCentral !== oldCentral) {
      atomicWriteFile(newCentral, content, 0o600);
      if (mirrorEnabled && newMirror) {
        atomicWriteFile(newMirror, content, 0o600);
      }
    }

    entry.title = titleMeta.title;
    entry.titleSource = TITLE_SOURCES.USER_DEFINED;
    entry.titleSlug = titleMeta.slug;
    entry.canonicalRelativePath = newRelPath;
    entry.namingVersion = '2.0';
    atomicWriteFile(regPath, JSON.stringify(registry, null, 2), 0o600);

    const indexContent = renderProjectIndexMarkdown(registry, config);
    atomicWriteFile(path.join(config.centralDir, 'index.md'), indexContent, 0o600);
    if (mirrorEnabled) {
      atomicWriteFile(path.join(config.mirrorDir, 'index.md'), indexContent, 0o600);
    }

    if (newCentral !== oldCentral) {
      if (fs.existsSync(oldCentral)) fs.rmSync(oldCentral, { force: true });
      if (mirrorEnabled && oldMirror && fs.existsSync(oldMirror)) fs.rmSync(oldMirror, { force: true });
    }

    return {
      ok: true,
      mode: 'apply',
      conversationId,
      previousTitle: entry.title,
      nextTitle: titleMeta.title,
      nextSlug: titleMeta.slug,
      oldRelativePath: oldRelPath,
      newRelativePath: newRelPath,
    };
  };

  if (!apply) {
    return run();
  }
  return withLock(config.stateDir, `conv-${conversationId}`, () =>
    withLock(config.stateDir, 'registry', run),
  );
}
