/**
 * @fileoverview Verificação multidimensional de integridade e cobertura observável (§40).
 *
 * Responsabilidade:
 * Auditar independentemente existência, integridade física (SHA-256), estrutura
 * Markdown consciente de cercas, paridade com o espelho, consistência do registry,
 * correspondência exata do `latest.md` e cobertura frente às conversas descobertas
 * nas fontes autorizadas do provedor.
 *
 * Fundamento:
 * Um verificador que apenas checa os arquivos já listados no registry retorna
 * `ok: true` mesmo quando conversas inteiras do projeto nunca foram exportadas
 * ou quando o registry está vazio. Por isso, a dimensão de cobertura é obrigatória.
 *
 * @see ../adapters/antigravity/discovery.mjs
 * @see ../export/markdown.mjs
 * @see ./registry.mjs
 */

import fs from 'node:fs';
import path from 'node:path';
import { discoverProjectConversations } from '../adapters/antigravity/discovery.mjs';
import { verifyMarkdownStructure } from '../export/markdown.mjs';
import { readJsonIfExists, sha256Hex } from './atomic.mjs';
import { verifyProjectIndex } from './index-doc.mjs';
import { readRegistryReadOnly, selectLatestConversation } from './registry.mjs';
import { getInternalSnapshotPath, resolveConfinedPath } from './structure.mjs';

/**
 * Executa verificação multidimensional completa em modo estritamente somente leitura.
 *
 * @param {{
 *   config: import('../config.mjs').BootstrapConfig,
 *   checkCoverage?: boolean,
 *   adapter?: { discoverProjectConversations?: typeof discoverProjectConversations }
 * }} params
 */
export function verifyBootstrapStorage({ config, checkCoverage = true, adapter = {} }) {
  const discoverFn = adapter.discoverProjectConversations || discoverProjectConversations;
  const registry = readRegistryReadOnly(config.stateDir);
  const discovery = checkCoverage
    ? discoverFn({ config, registry })
    : { conversations: [], limitations: ['COVERAGE_CHECK_SKIPPED'] };

  const findings = [];
  const conversationReports = [];
  let ok = true;

  if (!registry) {
    findings.push('REGISTRY_MISSING');
    if (discovery.conversations.some((c) => c.hasAnySource)) {
      findings.push('EMPTY_REGISTRY_WITH_AUTHORIZED_SESSIONS');
    }
    return {
      ok: false,
      findings,
      coverage: {
        totalDiscovered: discovery.conversations.length,
        exported: 0,
        unexported: discovery.conversations.filter((c) => c.status === 'UNEXPORTED').length,
        outdated: 0,
        partial: 0,
        muted: discovery.conversations.filter((c) => c.status === 'MUTED').length,
        sealed: discovery.conversations.filter((c) => c.status === 'SEALED').length,
        missingSource: discovery.conversations.filter((c) => c.status === 'MISSING_SOURCE').length,
      },
      latestCheck: { ok: false, errors: ['REGISTRY_MISSING'] },
      indexCheck: { ok: false, errors: ['REGISTRY_MISSING'] },
      conversations: [],
    };
  }

  const seenCanonicalPaths = new Map();
  for (const conv of Object.values(registry.conversations || {})) {
    const convErrors = [];
    let centralPath = null;
    let mirrorPath = null;

    if (conv.canonicalRelativePath) {
      const priorOwner = seenCanonicalPaths.get(conv.canonicalRelativePath);
      if (priorOwner && priorOwner !== conv.conversationId) {
        convErrors.push(`DUPLICATE_CANONICAL_PATH:${conv.canonicalRelativePath}`);
      } else {
        seenCanonicalPaths.set(conv.canonicalRelativePath, conv.conversationId);
      }
    }

    const snap = readJsonIfExists(getInternalSnapshotPath(config.stateDir, conv.conversationId));
    const expectedEvents = Array.isArray(snap?.record?.events) ? snap.record.events : undefined;
    const expectedEventIds = expectedEvents
      ? expectedEvents.map((e) => e.eventId).filter(Boolean)
      : undefined;

    const mirrorEnabled = Boolean(config.mirrorDir);
    try {
      centralPath = resolveConfinedPath(config.centralDir, conv.canonicalRelativePath);
      mirrorPath = mirrorEnabled ? resolveConfinedPath(config.mirrorDir, conv.canonicalRelativePath) : null;
    } catch (err) {
      convErrors.push(err.message);
    }

    const centralExists = Boolean(centralPath && fs.existsSync(centralPath));
    const mirrorExists = mirrorEnabled ? Boolean(mirrorPath && fs.existsSync(mirrorPath)) : false;
    if (!centralExists) convErrors.push('CENTRAL_FILE_MISSING');
    if (mirrorEnabled && !mirrorExists) convErrors.push('MIRROR_FILE_MISSING');

    let physicalCentral = 'FAIL';
    let physicalMirror = mirrorEnabled ? 'FAIL' : 'NOT_APPLICABLE';
    let structuralCentral = 'FAIL';
    let structuralMirror = mirrorEnabled ? 'FAIL' : 'NOT_APPLICABLE';

    if (centralExists && centralPath) {
      const centralRaw = fs.readFileSync(centralPath, 'utf8');
      const actualHash = sha256Hex(centralRaw);
      if (actualHash === conv.physicalHash) {
        physicalCentral = 'PASS';
      } else {
        convErrors.push('CENTRAL_PHYSICAL_HASH_MISMATCH');
      }
      const structRes = verifyMarkdownStructure(centralRaw, {
        isRawContent: true,
        conversationId: conv.conversationId,
        contentHash: conv.contentHash,
        expectedEventIds,
        expectedEvents,
      });
      if (structRes.ok) {
        structuralCentral = 'PASS';
      } else {
        convErrors.push(...structRes.errors.map((e) => `CENTRAL_${e}`));
      }
    }

    if (mirrorEnabled && mirrorExists && mirrorPath) {
      const mirrorRaw = fs.readFileSync(mirrorPath, 'utf8');
      const actualMirrorHash = sha256Hex(mirrorRaw);
      if (actualMirrorHash === conv.physicalHash) {
        physicalMirror = 'PASS';
      } else {
        convErrors.push('MIRROR_DIVERGENT_FROM_CENTRAL');
      }
      const structRes = verifyMarkdownStructure(mirrorRaw, {
        isRawContent: true,
        conversationId: conv.conversationId,
        contentHash: conv.contentHash,
        expectedEventIds,
        expectedEvents,
      });
      if (structRes.ok) {
        structuralMirror = 'PASS';
      } else {
        convErrors.push(...structRes.errors.map((e) => `MIRROR_${e}`));
      }
    }

    if (conv.collectionStatus === 'COMPLETE' && (conv.limitations || []).some((l) => l.startsWith('MISSING_CHUNK:'))) {
      convErrors.push('INCOMPATIBLE_STATE:COMPLETE_WITH_MISSING_CHUNK');
    }

    if (convErrors.length > 0) ok = false;
    conversationReports.push({
      conversationId: conv.conversationId,
      canonicalRelativePath: conv.canonicalRelativePath,
      physicalCentral,
      physicalMirror,
      structuralCentral,
      structuralMirror,
      errors: convErrors,
    });
  }

  // Verifica consistência do latest.md integral na central e no espelho (se habilitado).
  const mirrorEnabled = Boolean(config.mirrorDir);
  const expectedLatest = selectLatestConversation(registry);
  const centralLatestPath = path.join(config.centralDir, 'latest.md');
  const mirrorLatestPath = mirrorEnabled ? path.join(config.mirrorDir, 'latest.md') : null;
  const latestErrors = [];

  if (expectedLatest) {
    const expectedCentral = resolveConfinedPath(config.centralDir, expectedLatest.canonicalRelativePath);
    if (!fs.existsSync(centralLatestPath)) {
      latestErrors.push('CENTRAL_LATEST_MD_MISSING');
    } else if (fs.existsSync(expectedCentral)) {
      const expectedContent = fs.readFileSync(expectedCentral, 'utf8');
      if (fs.readFileSync(centralLatestPath, 'utf8') !== expectedContent) {
        latestErrors.push('CENTRAL_LATEST_MD_STALE_OR_STUB');
      }
    }

    if (mirrorEnabled && mirrorLatestPath) {
      if (!fs.existsSync(mirrorLatestPath)) {
        latestErrors.push('MIRROR_LATEST_MD_MISSING');
      } else if (fs.existsSync(expectedCentral)) {
        const expectedContent = fs.readFileSync(expectedCentral, 'utf8');
        if (fs.readFileSync(mirrorLatestPath, 'utf8') !== expectedContent) {
          latestErrors.push('MIRROR_LATEST_MD_STALE_OR_STUB');
        }
      }
    }
  }
  if (latestErrors.length > 0) ok = false;

  // Verifica consistência do index.md na central e no espelho (se habilitado).
  const indexErrors = [];
  if (Object.keys(registry.conversations || {}).length > 0) {
    const cIndexRes = verifyProjectIndex(path.join(config.centralDir, 'index.md'), registry, config);
    if (!cIndexRes.ok) indexErrors.push(...cIndexRes.errors.map((e) => `CENTRAL_${e}`));
    if (mirrorEnabled) {
      const mIndexRes = verifyProjectIndex(path.join(config.mirrorDir, 'index.md'), registry, config);
      if (!mIndexRes.ok) indexErrors.push(...mIndexRes.errors.map((e) => `MIRROR_${e}`));
    }
  }
  if (indexErrors.length > 0) ok = false;

  // Verifica cobertura observável contra history.jsonl.
  const coverage = {
    totalDiscovered: discovery.conversations.length,
    exported: 0,
    unexported: 0,
    outdated: 0,
    partial: 0,
    muted: 0,
    sealed: 0,
    missingSource: 0,
  };
  for (const item of discovery.conversations) {
    if (item.status === 'EXPORTED') coverage.exported += 1;
    else if (item.status === 'UNEXPORTED') {
      coverage.unexported += 1;
      findings.push(`UNEXPORTED_CONVERSATION:${item.conversationId}`);
    } else if (item.status === 'OUTDATED') {
      coverage.outdated += 1;
      findings.push(`OUTDATED_CONVERSATION:${item.conversationId}`);
    } else if (item.status === 'PARTIAL') {
      coverage.partial += 1;
    } else if (item.status === 'MUTED') {
      coverage.muted += 1;
    } else if (item.status === 'SEALED') {
      coverage.sealed += 1;
    } else if (item.status === 'MISSING_SOURCE') {
      coverage.missingSource += 1;
    }
  }

  if (checkCoverage && (coverage.unexported > 0 || coverage.outdated > 0)) {
    ok = false;
  }

  const mirrorErrors = [];
  if (mirrorEnabled) {
    for (const c of conversationReports) {
      if (c.physicalMirror !== 'PASS' || c.structuralMirror !== 'PASS') {
        for (const err of c.errors) {
          if (err.startsWith('MIRROR_') && !mirrorErrors.includes(err)) {
            mirrorErrors.push(err);
          }
        }
        if (mirrorErrors.length === 0) {
          mirrorErrors.push(`MIRROR_CONVERSATION_FAILED:${c.conversationId}`);
        }
      }
    }
    for (const err of [...latestErrors, ...indexErrors]) {
      if (err.startsWith('MIRROR_') && !mirrorErrors.includes(err)) {
        mirrorErrors.push(err);
      }
    }
  }
  const mirrorPass = mirrorEnabled ? mirrorErrors.length === 0 : true;

  return {
    ok,
    findings,
    coverage,
    latestCheck: {
      ok: latestErrors.length === 0,
      selectedConversationId: expectedLatest?.conversationId || null,
      errors: latestErrors,
    },
    indexCheck: {
      ok: indexErrors.length === 0,
      errors: indexErrors,
    },
    mirrorCheck: {
      status: mirrorEnabled ? (mirrorPass ? 'PASS' : 'FAIL') : 'NOT_APPLICABLE',
      reason: mirrorEnabled ? (mirrorPass ? null : (mirrorErrors.join(',') || 'MIRROR_CHECK_FAILED')) : 'MIRROR_DISABLED',
      errors: mirrorEnabled ? mirrorErrors : [],
    },
    conversations: conversationReports,
  };
}
