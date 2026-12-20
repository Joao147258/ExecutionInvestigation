/**
 * @fileoverview Migração não destrutiva do layout legado (`projects/<hash>/`) para o layout canônico.
 *
 * Responsabilidade:
 * Identificar registros legados no formato `projects/<projectId>/conversations/` na
 * central ou no espelho, reexportar as conversas confirmadas no layout canônico
 * (`sessions/YYYY/MM/DD/`), verificar integridade dos substitutos e arquivar os
 * diretórios legados em `stateDir/legacy-archive/` somente quando `apply: true`.
 *
 * Fundamento (§43):
 * Nunca remover arquivos anteriores antes de comprovar a existência e integridade
 * dos arquivos canônicos substitutos.
 *
 * @see ./recovery.mjs
 * @see ./storage/verifier.mjs
 */

import fs from 'node:fs';
import path from 'node:path';
import { ensurePrivateDir } from './config.mjs';
import { recoverConversations } from './recovery.mjs';
import { verifyBootstrapStorage } from './storage/verifier.mjs';

function collectLegacyConversationIds(legacyProjectsDir) {
  const ids = new Set();
  if (!fs.existsSync(legacyProjectsDir)) return [];
  for (const proj of fs.readdirSync(legacyProjectsDir, { withFileTypes: true })) {
    if (!proj.isDirectory()) continue;
    const convsDir = path.join(legacyProjectsDir, proj.name, 'conversations');
    if (!fs.existsSync(convsDir)) continue;
    for (const conv of fs.readdirSync(convsDir, { withFileTypes: true })) {
      if (conv.isDirectory()) ids.add(conv.name);
    }
  }
  return [...ids];
}

/**
 * Audita (`apply=false`) ou executa (`apply=true`) a reorganização segura de
 * artefatos legados para a estrutura canônica `sessions/YYYY/MM/DD/`.
 *
 * @param {{ config: import('./config.mjs').BootstrapConfig, apply?: boolean }} params
 */
export function reorganizeLegacyLayout({ config, apply = false }) {
  const mirrorEnabled = Boolean(config.mirrorDir);
  const centralLegacyDir = path.join(config.centralDir, 'projects');
  const mirrorLegacyDir = mirrorEnabled ? path.join(config.mirrorDir, 'projects') : null;
  const hasCentralLegacy = fs.existsSync(centralLegacyDir);
  const hasMirrorLegacy = Boolean(mirrorLegacyDir && fs.existsSync(mirrorLegacyDir));

  if (!hasCentralLegacy && !hasMirrorLegacy) {
    return {
      mode: apply ? 'apply' : 'dry-run',
      ok: true,
      legacyDetected: false,
      legacyConversationIds: [],
      actions: [],
    };
  }

  const legacyIds = [
    ...new Set([
      ...collectLegacyConversationIds(centralLegacyDir),
      ...(mirrorLegacyDir ? collectLegacyConversationIds(mirrorLegacyDir) : []),
    ]),
  ];

  if (!apply) {
    return {
      mode: 'dry-run',
      ok: true,
      legacyDetected: true,
      legacyConversationIds: legacyIds,
      actions: [
        ...(hasCentralLegacy ? ['WOULD_ARCHIVE_CENTRAL_LEGACY_PROJECTS_AFTER_VERIFY'] : []),
        ...(hasMirrorLegacy ? ['WOULD_ARCHIVE_MIRROR_LEGACY_PROJECTS_AFTER_VERIFY'] : []),
      ],
    };
  }

  const actions = [];
  for (const convId of legacyIds) {
    const rec = recoverConversations({ config, conversationId: convId, apply: true });
    if (rec.ok) {
      actions.push(`REEXPORTED_CANONICAL:${convId}`);
    } else {
      actions.push(`LEGACY_REEXPORT_SKIPPED:${convId}:${rec.reason || 'UNASSOCIATED'}`);
    }
  }

  // Arquiva diretórios legados apenas após verificar os arquivos canônicos existentes.
  const verification = verifyBootstrapStorage({ config, checkCoverage: false });
  if (!verification.ok) {
    return {
      mode: 'apply',
      ok: false,
      legacyDetected: true,
      legacyConversationIds: legacyIds,
      actions,
      reason: 'CANONICAL_VERIFICATION_FAILED_ABORTING_ARCHIVE',
    };
  }

  const archiveRoot = path.join(config.stateDir, 'legacy-archive', String(Date.now()));
  ensurePrivateDir(archiveRoot);

  if (hasCentralLegacy) {
    const dest = path.join(archiveRoot, 'central-projects');
    fs.cpSync(centralLegacyDir, dest, { recursive: true });
    fs.rmSync(centralLegacyDir, { recursive: true, force: true });
    actions.push(`ARCHIVED_CENTRAL_LEGACY:${dest}`);
  }

  if (hasMirrorLegacy && mirrorLegacyDir) {
    const dest = path.join(archiveRoot, 'mirror-projects');
    fs.cpSync(mirrorLegacyDir, dest, { recursive: true });
    fs.rmSync(mirrorLegacyDir, { recursive: true, force: true });
    actions.push(`ARCHIVED_MIRROR_LEGACY:${dest}`);
  }

  return {
    mode: 'apply',
    ok: true,
    legacyDetected: true,
    legacyConversationIds: legacyIds,
    actions,
  };
}
