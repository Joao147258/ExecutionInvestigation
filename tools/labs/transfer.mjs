/**
 * @fileoverview Transferência seletiva, confinada e em memória para sandboxes (`tools/labs/transfer.mjs`).
 *
 * Garantias:
 * - Seleção estrita por allowlist.
 * - Confinamento de caminho e resolução segura de symlinks (bloqueia escapes).
 * - Bloqueio de arquivos sensíveis (`.env`, `oauth_creds.json`, chaves privadas).
 * - Sanitização complementar em memória e transferência direta via stdin (sem arquivos temporários).
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { assertConfinedPath, safeRealpath } from '../platform/index.mjs';
import { sanitizeValue } from '../execution-history/index.mjs';

const SENSITIVE_BASENAME_PATTERNS = [
  /^\.env(?:\..+)?$/i,
  /^oauth_creds\.json$/i,
  /^credentials(?:\..+)?$/i,
  /\.pem$/i,
  /\.key$/i,
  /^id_ed25519(?:\..*)?$/i,
  /^id_rsa(?:\..*)?$/i,
];

function isSensitiveFilename(filePath) {
  const base = path.basename(filePath);
  if (base === '.env.example') return false;
  return SENSITIVE_BASENAME_PATTERNS.some((re) => re.test(base));
}

function applyRewriteRules(content, rewriteRules = []) {
  let out = String(content);
  for (const rule of rewriteRules) {
    if (!rule || typeof rule.from !== 'string' || typeof rule.to !== 'string') continue;
    out = out.split(rule.from).join(rule.to);
  }
  return out;
}

/**
 * Prepara itens de transferência em memória a partir de uma allowlist explícita.
 * Nunca escreve arquivos temporários nem copia diretórios globais inteiros.
 *
 * @param {{
 *   allowlist: Array<{ sourceRel: string, destRel: string }>,
 *   sourceRoot: string,
 *   sandboxRoot?: string,
 *   rewriteRules?: Array<{ from: string, to: string }>
 * }} options
 */
export function prepareSelectiveTransfer({
  allowlist = [],
  sourceRoot,
  sandboxRoot = '/workspace/.lab-transferred',
  rewriteRules = [],
}) {
  const realRoot = safeRealpath(sourceRoot);
  if (!realRoot.real) {
    return { ok: false, status: 'BLOCKED', errors: [`SOURCE_ROOT_UNREACHABLE:${realRoot.status}`], items: [] };
  }

  const items = [];
  const errors = [];
  const blocked = [];

  for (const entry of allowlist) {
    if (!entry || typeof entry.sourceRel !== 'string' || typeof entry.destRel !== 'string') {
      errors.push('INVALID_ALLOWLIST_ENTRY');
      continue;
    }

    let confinedSrc;
    try {
      confinedSrc = assertConfinedPath(realRoot.real, entry.sourceRel);
    } catch (err) {
      blocked.push({ sourceRel: entry.sourceRel, reason: err.message });
      continue;
    }

    if (isSensitiveFilename(confinedSrc)) {
      blocked.push({ sourceRel: entry.sourceRel, reason: 'SENSITIVE_FILE_EXCLUDED' });
      continue;
    }

    const realFile = safeRealpath(confinedSrc);
    if (!realFile.real) {
      errors.push(`ALLOWLIST_SOURCE_MISSING:${entry.sourceRel}`);
      continue;
    }

    // Bloqueia symlink que aponta para fora da raiz autorizada
    try {
      assertConfinedPath(realRoot.real, path.relative(realRoot.real, realFile.real));
    } catch {
      blocked.push({ sourceRel: entry.sourceRel, reason: 'SYMLINK_ESCAPE_BLOCKED' });
      continue;
    }

    if (!fs.statSync(realFile.real).isFile()) {
      blocked.push({ sourceRel: entry.sourceRel, reason: 'ONLY_REGULAR_FILES_ALLOWED' });
      continue;
    }

    if (entry.destRel.includes('..') || path.isAbsolute(entry.destRel)) {
      blocked.push({ sourceRel: entry.sourceRel, reason: 'UNSAFE_SANDBOX_DEST_REL' });
      continue;
    }

    const raw = fs.readFileSync(realFile.real, 'utf8');
    const rewritten = applyRewriteRules(raw, rewriteRules);
    const san = sanitizeValue(rewritten, { profile: 'external' });
    const content = String(san.sanitized);
    const destPath = path.posix.join(sandboxRoot, entry.destRel.split(path.sep).join('/'));

    items.push({
      sourceRel: entry.sourceRel,
      destPath,
      content,
      bytes: Buffer.byteLength(content, 'utf8'),
      sha256: crypto.createHash('sha256').update(content, 'utf8').digest('hex'),
      redactedCount: san.redactionCount,
    });
  }

  return {
    ok: errors.length === 0 && blocked.length === 0,
    status: errors.length === 0 && blocked.length === 0 ? 'PASS' : 'BLOCKED',
    items,
    blocked,
    errors,
  };
}

/**
 * Executa a transferência direta via stdin para a sandbox sem registrar conteúdo em logs.
 *
 * @param {object} backend
 * @param {string} sandboxName
 * @param {Array<{ destPath: string, content: string, bytes: number, sha256: string, redactedCount: number }>} items
 */
export function executeDirectTransfer(backend, sandboxName, items = []) {
  const transferred = [];
  const errors = [];

  for (const item of items) {
    const res = backend.transferContent(sandboxName, {
      destPath: item.destPath,
      content: item.content,
    });
    if (!res.ok) {
      errors.push({ destPath: item.destPath, exitCode: res.exitCode, error: res.stderr || res.error || 'TRANSFER_FAILED' });
    } else {
      transferred.push({
        destPath: item.destPath,
        bytes: item.bytes,
        sha256: item.sha256,
        redactedCount: item.redactedCount,
      });
    }
  }

  return {
    ok: errors.length === 0,
    transferredCount: transferred.length,
    transferred,
    errors,
  };
}
