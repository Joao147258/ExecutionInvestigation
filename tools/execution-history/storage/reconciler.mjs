/**
 * @fileoverview Reconciliação não destrutiva entre central, espelho, registry e `latest.md`.
 *
 * Responsabilidade:
 * Detectar divergências após falhas parciais (ex.: queda entre gravação central,
 * espelho, registry e `latest.md`) e repará-las sob lock sem sobrescrever artefatos
 * centrais íntegros com dados corrompidos do espelho.
 *
 * @see ./registry.mjs
 * @see ./verifier.mjs
 */

import fs from 'node:fs';
import path from 'node:path';
import { verifyMarkdownStructure } from '../export/markdown.mjs';
import { atomicWriteFile, readJsonIfExists, sha256Hex } from './atomic.mjs';
import { renderProjectIndexMarkdown, verifyProjectIndex } from './index-doc.mjs';
import { withLock } from './locks.mjs';
import { getRegistryFilePath, readRegistryReadOnly, selectLatestConversation } from './registry.mjs';
import { resolveConfinedPath } from './structure.mjs';

/**
 * Audita (`apply=false`) ou reconcilia (`apply=true`) o armazenamento do Bootstrap.
 *
 * @param {{ config: import('../config.mjs').BootstrapConfig, apply?: boolean }} params
 */
export function reconcileStorage({ config, apply = false }) {
  const findings = [];
  const actions = [];

  const run = () => {
    const registry = readRegistryReadOnly(config.stateDir);
    if (!registry) {
      findings.push('REGISTRY_MISSING');
      return;
    }

    const mirrorEnabled = Boolean(config.mirrorDir);
    let regDirty = false;
    for (const conv of Object.values(registry.conversations || {})) {
      const centralPath = resolveConfinedPath(config.centralDir, conv.canonicalRelativePath);
      const mirrorPath = mirrorEnabled ? resolveConfinedPath(config.mirrorDir, conv.canonicalRelativePath) : null;
      const snapPath = resolveConfinedPath(config.stateDir, path.posix.join('snapshots', `${conv.conversationId}.json`));

      if (!fs.existsSync(centralPath)) {
        findings.push(`MISSING_CENTRAL_MD:${conv.conversationId}`);
        continue;
      }

      const centralRaw = fs.readFileSync(centralPath, 'utf8');
      const centralHash = sha256Hex(centralRaw);
      const centralStruct = verifyMarkdownStructure(centralRaw, {
        isRawContent: true,
        conversationId: conv.conversationId,
        contentHash: conv.contentHash,
      });

      if (!centralStruct.ok) {
        findings.push(`INVALID_CENTRAL_MD:${conv.conversationId}:${centralStruct.errors.join(',')}`);
        continue;
      }

      if (centralHash !== conv.physicalHash) {
        findings.push(`REGISTRY_PHYSICAL_HASH_STALE:${conv.conversationId}`);
        if (apply) {
          conv.physicalHash = centralHash;
          regDirty = true;
          actions.push(`UPDATED_REGISTRY_HASH:${conv.conversationId}`);
        }
      }

      if (mirrorEnabled && mirrorPath) {
        const mirrorOk = fs.existsSync(mirrorPath) && sha256Hex(fs.readFileSync(mirrorPath, 'utf8')) === centralHash;
        if (!mirrorOk) {
          findings.push(`STALE_OR_MISSING_MIRROR:${conv.conversationId}`);
          if (apply) {
            atomicWriteFile(mirrorPath, centralRaw, 0o600);
            actions.push(`RESYNCED_MIRROR:${conv.conversationId}`);
          }
        }
      }

      if (!fs.existsSync(snapPath)) {
        findings.push(`MISSING_INTERNAL_SNAPSHOT:${conv.conversationId}`);
      }
    }

    const expectedLatest = selectLatestConversation(registry);
    if (expectedLatest) {
      if (registry.latestConversationId !== expectedLatest.conversationId) {
        findings.push(`LATEST_POINTER_STALE:${registry.latestConversationId}->${expectedLatest.conversationId}`);
        if (apply) {
          registry.latestConversationId = expectedLatest.conversationId;
          regDirty = true;
        }
      }

      const latestSourceCentral = resolveConfinedPath(config.centralDir, expectedLatest.canonicalRelativePath);
      if (fs.existsSync(latestSourceCentral)) {
        const expectedContent = fs.readFileSync(latestSourceCentral, 'utf8');
        const cLatest = path.join(config.centralDir, 'latest.md');

        if (!fs.existsSync(cLatest) || fs.readFileSync(cLatest, 'utf8') !== expectedContent) {
          findings.push('CENTRAL_LATEST_MD_OUT_OF_SYNC');
          if (apply) {
            atomicWriteFile(cLatest, expectedContent, 0o600);
            actions.push('RESYNCED_CENTRAL_LATEST_MD');
          }
        }
        if (mirrorEnabled) {
          const mLatest = path.join(config.mirrorDir, 'latest.md');
          if (!fs.existsSync(mLatest) || fs.readFileSync(mLatest, 'utf8') !== expectedContent) {
            findings.push('MIRROR_LATEST_MD_OUT_OF_SYNC');
            if (apply) {
              atomicWriteFile(mLatest, expectedContent, 0o600);
              actions.push('RESYNCED_MIRROR_LATEST_MD');
            }
          }
        }
      }
    }

    if (apply && regDirty) {
      atomicWriteFile(getRegistryFilePath(config.stateDir), JSON.stringify(registry, null, 2), 0o600);
      actions.push('UPDATED_REGISTRY');
    }

    const cIndex = path.join(config.centralDir, 'index.md');
    const cIndexCheck = verifyProjectIndex(cIndex, registry, config);
    if (!cIndexCheck.ok) {
      findings.push('CENTRAL_INDEX_MD_OUT_OF_SYNC');
      if (apply) {
        atomicWriteFile(cIndex, renderProjectIndexMarkdown(registry, config), 0o600);
        actions.push('RESYNCED_CENTRAL_INDEX_MD');
      }
    }
    if (mirrorEnabled) {
      const mIndex = path.join(config.mirrorDir, 'index.md');
      const mIndexCheck = verifyProjectIndex(mIndex, registry, config);
      if (!mIndexCheck.ok) {
        findings.push('MIRROR_INDEX_MD_OUT_OF_SYNC');
        if (apply) {
          atomicWriteFile(mIndex, renderProjectIndexMarkdown(registry, config), 0o600);
          actions.push('RESYNCED_MIRROR_INDEX_MD');
        }
      }
    }
  };

  if (apply) {
    withLock(config.stateDir, 'registry', run);
  } else {
    run();
  }

  const queuePath = path.join(config.stateDir, 'pending-queue.json');
  const pendingQueue = readJsonIfExists(queuePath) || { items: [] };

  return {
    mode: apply ? 'apply' : 'audit',
    ok: findings.length === 0 || (apply && actions.length > 0),
    findings,
    actions,
    pendingQueue,
  };
}
