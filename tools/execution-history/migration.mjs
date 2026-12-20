/**
 * @fileoverview Planejamento de migração (dry-run) e transição controlada para formato/nomenclatura v2.0.
 *
 * Responsabilidade:
 * Inspecionar históricos existentes no registry e nas fontes autorizadas para gerar
 * um plano determinístico de migração para o formato v2.0 e nomenclatura v2.0,
 * identificando colisões, impactos e estratégia de rollback sem alterar arquivos reais
 * no modo padrão (`apply: false`).
 *
 * Fundamento (§35):
 * - Nunca executar migração real dos históricos existentes sem autorização humana específica.
 * - Preservar identidade, conteúdo autorizado, proveniência e histórico de versões para rollback.
 *
 * @see ./storage/registry.mjs
 * @see ./storage/structure.mjs
 * @see ./recovery.mjs
 */

import fs from 'node:fs';
import path from 'node:path';
import { discoverProjectConversations } from './adapters/antigravity/discovery.mjs';
import { ensurePrivateDir } from './config.mjs';
import { renderCanonicalMarkdown } from './export/markdown.mjs';
import { verifyCanonicalRoundTrip } from './export/reconstructor.mjs';
import { runBootstrapPipeline } from './pipeline.mjs';
import { buildPresentationModel, DOCUMENT_FORMAT_VERSION } from './presentation/model.mjs';
import { FALLBACK_SLUG, NAMING_VERSION, resolveConversationTitle } from './presentation/naming.mjs';
import { atomicWriteFile, readJsonIfExists, sha256Hex } from './storage/atomic.mjs';
import { renderProjectIndexMarkdown } from './storage/index-doc.mjs';
import { withLock } from './storage/locks.mjs';
import { getRegistryFilePath, readRegistryReadOnly, renameConversationHistory } from './storage/registry.mjs';
import { getInternalSnapshotPath, resolveCanonicalSessionRelPath, resolveConfinedPath } from './storage/structure.mjs';
import { verifyBootstrapStorage } from './storage/verifier.mjs';

/**
 * Gera o plano determinístico de migração em modo estritamente somente leitura.
 *
 * @param {{ config: import('./config.mjs').BootstrapConfig }} params
 */
export function planFormatAndNamingMigration({ config }) {
  const registry = readRegistryReadOnly(config.stateDir);
  const discovery = discoverProjectConversations({ config, registry });
  const discoveredById = new Map(discovery.conversations.map((c) => [c.conversationId, c]));

  if (!registry) {
    return {
      mode: 'dry-run',
      ok: true,
      registryPresent: false,
      totalConversations: 0,
      items: [],
      limitations: ['REGISTRY_MISSING'],
      rollbackPlan: 'Nenhuma alteração necessária sem registry.',
    };
  }

  const simulatedConversations = {};
  const items = [];
  const proposedPathOwners = new Map();

  for (const conv of Object.values(registry.conversations || {})) {
    const convId = conv.conversationId;
    const disc = discoveredById.get(convId) || null;
    const snap = readJsonIfExists(getInternalSnapshotPath(config.stateDir, convId));
    const events = Array.isArray(snap?.record?.events) ? snap.record.events : [];

    const titleMeta =
      conv.title && conv.titleSource
        ? {
            title: conv.title,
            titleSource: conv.titleSource,
            slug: conv.titleSlug || FALLBACK_SLUG,
          }
        : resolveConversationTitle({
            providerTitle: conv.title || null,
            events,
            rootSessionId: convId,
          });

    const currentFormatVersion = conv.documentFormatVersion || '1.0';
    const currentNamingVersion = conv.namingVersion || '1.0';

    const nextPathInfo = resolveCanonicalSessionRelPath({
      directoryKey: config.directoryKey,
      projectIdentifier: config.projectIdentifier,
      conversationId: convId,
      startedAt: conv.startedAt,
      timezone: config.timezone,
      titleSlug: titleMeta.slug,
      existingConversations: simulatedConversations,
      forceRename: true,
    });
    simulatedConversations[convId] = {
      ...conv,
      canonicalRelativePath: nextPathInfo.relativePath,
    };

    const collisions = [];
    const owner = proposedPathOwners.get(nextPathInfo.relativePath);
    if (owner && owner !== convId) {
      collisions.push(`PROPOSED_PATH_COLLISION:${owner}`);
    } else {
      proposedPathOwners.set(nextPathInfo.relativePath, convId);
    }

    const sourceAvailable = Boolean(disc?.hasAnySource);
    const snapshotAvailable = Boolean(snap);
    const itemLimitations = [];
    if (!sourceAvailable && !snapshotAvailable) {
      itemLimitations.push('NO_PROVIDER_SOURCE_OR_SNAPSHOT_FOR_REEXPORT');
    } else if (!sourceAvailable && snapshotAvailable) {
      itemLimitations.push('SOURCE_UNAVAILABLE_FALLBACK_TO_SNAPSHOT');
    }

    const needsRename = conv.canonicalRelativePath !== nextPathInfo.relativePath;
    const needsFormatUpgrade = currentFormatVersion !== DOCUMENT_FORMAT_VERSION;
    const isLatest = registry.latestConversationId === convId;

    let currentBytesUtf8 = null;
    let integrityBefore = false;
    try {
      const currentCentralPath = resolveConfinedPath(config.centralDir, conv.canonicalRelativePath);
      if (fs.existsSync(currentCentralPath)) {
        const currentRaw = fs.readFileSync(currentCentralPath, 'utf8');
        currentBytesUtf8 = Buffer.byteLength(currentRaw, 'utf8');
        integrityBefore = sha256Hex(currentRaw) === conv.physicalHash;
      }
    } catch {
      // Caminho inválido ou ausente permanece sinalizado via integrityBefore: false.
    }

    let projectedBytesUtf8 = null;
    let sizeMeasurement = 'UNAVAILABLE';
    let redundancySummary = null;
    let reconstructible = null;

    if (snapshotAvailable && snap?.record) {
      const rec = snap.record;
      const previewModel = buildPresentationModel({
        projectName: config.projectName,
        projectIdentifier: config.projectIdentifier,
        projectId: rec.identity?.projectId || registry.projectId,
        provider: config.provider,
        providerVersion: rec.providerVersion || 'unknown',
        conversationId: convId,
        workspaceRoot: rec.identity?.canonicalWorkspaceRoot || config.expectedWorkspaceRoot,
        titleMeta,
        timezone: config.timezone,
        startedAt: rec.startedAt || conv.startedAt,
        lastActivityAt: rec.lastActivityAt || conv.lastActivityAt,
        lastDirectHumanActivityAt: rec.lastDirectHumanActivityAt || conv.lastDirectHumanActivityAt,
        exportedAt: rec.lastExportedAt || new Date().toISOString(),
        sessions: Array.isArray(rec.sessions) ? rec.sessions : [],
        totalCollected: events.length,
        events,
        complementaryOutputs: rec.complementaryOutputs || [],
        limitations: rec.limitations || [],
        redactions: rec.redactions || { totalCount: 0, ruleIds: [] },
        pendingTaskIds: rec.pendingTaskIds || [],
        contentHash: rec.contentHash || conv.contentHash,
        states: rec.states || {},
      });
      const previewMd = renderCanonicalMarkdown(previewModel);
      projectedBytesUtf8 = Buffer.byteLength(previewMd, 'utf8');
      sizeMeasurement = 'MEASURED_FROM_SNAPSHOT';
      redundancySummary = previewModel.contentStats;
      reconstructible = verifyCanonicalRoundTrip(events, previewMd).ok;
    }

    const bytesSaved =
      currentBytesUtf8 !== null && projectedBytesUtf8 !== null
        ? currentBytesUtf8 - projectedBytesUtf8
        : null;
    const reductionPercent =
      bytesSaved !== null && currentBytesUtf8 > 0
        ? Number(((bytesSaved / currentBytesUtf8) * 100).toFixed(2))
        : null;

    items.push({
      conversationId: convId,
      currentPath: conv.canonicalRelativePath,
      proposedPath: nextPathInfo.relativePath,
      title: titleMeta.title,
      titleSource: titleMeta.titleSource,
      titleSlug: titleMeta.slug,
      collisions,
      currentFormatVersion,
      proposedFormatVersion: DOCUMENT_FORMAT_VERSION,
      currentNamingVersion,
      proposedNamingVersion: NAMING_VERSION,
      sourceAvailable,
      snapshotAvailable,
      integrityBefore,
      reconstructible,
      sizeMeasurement,
      currentBytesUtf8,
      projectedBytesUtf8,
      bytesSaved,
      reductionPercent,
      redundancySummary,
      registryChanges: {
        updateCanonicalRelativePath: needsRename,
        updateTitleMetadata: !conv.title || !conv.titleSource,
        updateFormatVersion: needsFormatUpgrade,
        updateNamingVersion: currentNamingVersion !== NAMING_VERSION,
      },
      impacts: {
        central: needsRename ? 'MOVE_AND_REWRITE' : needsFormatUpgrade ? 'REWRITE' : 'NONE',
        mirror: needsRename ? 'MOVE_AND_REWRITE' : needsFormatUpgrade ? 'REWRITE' : 'NONE',
        latest: isLatest && (needsRename || needsFormatUpgrade) ? 'REFRESH_LATEST_MD' : 'NONE',
        index: 'GENERATE_OR_UPDATE_INDEX_MD',
      },
      limitations: itemLimitations,
      rollbackPlan:
        'Restaurar backup de registry.json, centralDir e mirrorDir a partir de stateDir/migration-backup/<timestamp>/.',
    });
  }

  return {
    mode: 'dry-run',
    ok: items.every((i) => i.collisions.length === 0),
    registryPresent: true,
    totalConversations: items.length,
    pendingUpgradeCount: items.filter(
      (i) =>
        i.currentFormatVersion !== DOCUMENT_FORMAT_VERSION ||
        i.currentNamingVersion !== NAMING_VERSION ||
        i.currentPath !== i.proposedPath,
    ).length,
    items,
    limitations: discovery.limitations || [],
    rollbackPlan:
      'Antes de qualquer aplicação real, criar cópia em stateDir/migration-backup/<ts>/ (registry + central + mirror) e reverter integralmente em caso de falha na verificação pós-migração.',
  };
}

/**
 * Executa a migração controlada (`apply: true`) com backup prévio e rollback automático em falha.
 * Por padrão (`apply: false`), retorna apenas o plano em dry-run.
 *
 * @param {{ config: import('./config.mjs').BootstrapConfig, apply?: boolean }} params
 */
export function applyFormatAndNamingMigration({ config, apply = false }) {
  const plan = planFormatAndNamingMigration({ config });
  if (!apply) {
    return plan;
  }
  if (!plan.ok || !plan.registryPresent) {
    return {
      ...plan,
      mode: 'apply',
      ok: false,
      reason: 'MIGRATION_PRECHECK_FAILED',
    };
  }

  const backupRoot = path.join(config.stateDir, 'migration-backup', String(Date.now()));
  ensurePrivateDir(backupRoot);
  const regPath = getRegistryFilePath(config.stateDir);
  const mirrorEnabled = Boolean(config.mirrorDir);
  if (fs.existsSync(regPath)) {
    fs.copyFileSync(regPath, path.join(backupRoot, 'registry.json'));
  }
  if (fs.existsSync(config.centralDir)) {
    fs.cpSync(config.centralDir, path.join(backupRoot, 'central'), { recursive: true });
  }
  if (mirrorEnabled && fs.existsSync(config.mirrorDir)) {
    fs.cpSync(config.mirrorDir, path.join(backupRoot, 'mirror'), { recursive: true });
  }

  const rollback = () => {
    if (fs.existsSync(path.join(backupRoot, 'registry.json'))) {
      fs.copyFileSync(path.join(backupRoot, 'registry.json'), regPath);
    }
    if (fs.existsSync(path.join(backupRoot, 'central'))) {
      fs.rmSync(config.centralDir, { recursive: true, force: true });
      fs.cpSync(path.join(backupRoot, 'central'), config.centralDir, { recursive: true });
    }
    if (mirrorEnabled && fs.existsSync(path.join(backupRoot, 'mirror'))) {
      fs.rmSync(config.mirrorDir, { recursive: true, force: true });
      fs.cpSync(path.join(backupRoot, 'mirror'), config.mirrorDir, { recursive: true });
    }
  };

  const actions = [];
  try {
    for (const item of plan.items) {
      if (item.sourceAvailable) {
        const res = runBootstrapPipeline({
          payload: {
            conversationId: item.conversationId,
            workspacePaths: [config.expectedWorkspaceRoot],
            fullyIdle: true,
            userDefinedTitle: item.titleSource === 'USER_DEFINED' ? item.title : undefined,
          },
          config,
          dryRun: false,
          requireTranscriptPath: false,
          triggerReason: 'format-migration-v2',
        });
        if (!res.ok) {
          throw new Error(`REEXPORT_FAILED:${item.conversationId}:${res.reason}`);
        }
        actions.push(`REEXPORTED_V2:${item.conversationId}`);
      }

      if (item.currentPath !== item.proposedPath) {
        withLock(config.stateDir, 'registry', () => {
          const currentReg = readRegistryReadOnly(config.stateDir);
          const entry = currentReg?.conversations?.[item.conversationId];
          if (entry && entry.canonicalRelativePath !== item.proposedPath) {
            const oldCentral = resolveConfinedPath(config.centralDir, entry.canonicalRelativePath);
            const oldMirror = mirrorEnabled ? resolveConfinedPath(config.mirrorDir, entry.canonicalRelativePath) : null;
            const newCentral = resolveConfinedPath(config.centralDir, item.proposedPath);
            const newMirror = mirrorEnabled ? resolveConfinedPath(config.mirrorDir, item.proposedPath) : null;
            if (fs.existsSync(oldCentral)) {
              const content = fs.readFileSync(oldCentral, 'utf8');
              atomicWriteFile(newCentral, content, 0o600);
              if (mirrorEnabled && newMirror) {
                atomicWriteFile(newMirror, content, 0o600);
              }
              entry.canonicalRelativePath = item.proposedPath;
              entry.namingVersion = NAMING_VERSION;
              atomicWriteFile(regPath, JSON.stringify(currentReg, null, 2), 0o600);
              fs.rmSync(oldCentral, { force: true });
              if (mirrorEnabled && oldMirror && fs.existsSync(oldMirror)) fs.rmSync(oldMirror, { force: true });
              actions.push(`RENAMED_V2:${item.conversationId}:${item.proposedPath}`);
            }
          }
        });
      }
    }

    // Garante index.md e latest.md sincronizados após renomeações.
    withLock(config.stateDir, 'registry', () => {
      const finalReg = readRegistryReadOnly(config.stateDir);
      if (finalReg) {
        const latestEntry = finalReg.conversations?.[finalReg.latestConversationId];
        if (latestEntry) {
          const latestSrc = resolveConfinedPath(config.centralDir, latestEntry.canonicalRelativePath);
          if (fs.existsSync(latestSrc)) {
            const latestContent = fs.readFileSync(latestSrc, 'utf8');
            atomicWriteFile(path.join(config.centralDir, 'latest.md'), latestContent, 0o600);
            if (mirrorEnabled) {
              atomicWriteFile(path.join(config.mirrorDir, 'latest.md'), latestContent, 0o600);
            }
          }
        }
        const indexContent = renderProjectIndexMarkdown(finalReg, config);
        atomicWriteFile(path.join(config.centralDir, 'index.md'), indexContent, 0o600);
        if (mirrorEnabled) {
          atomicWriteFile(path.join(config.mirrorDir, 'index.md'), indexContent, 0o600);
        }
      }
    });

    const verify = verifyBootstrapStorage({ config, checkCoverage: false });
    if (!verify.ok) {
      throw new Error(`POST_MIGRATION_VERIFICATION_FAILED:${verify.findings.join(',')}`);
    }

    return {
      mode: 'apply',
      ok: true,
      backupRoot,
      actions,
      verificationOk: verify.ok,
    };
  } catch (err) {
    rollback();
    return {
      mode: 'apply',
      ok: false,
      rolledBack: true,
      backupRoot,
      reason: err.message,
      actions,
    };
  }
}

// Reexporta helper para uso direto quando necessário.
export { renameConversationHistory };
