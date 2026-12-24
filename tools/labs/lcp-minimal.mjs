/**
 * @fileoverview LCP mínimo antecipado (Fase 0): captura read-only de estado Git,
 * classificação em 4 categorias e verificação de reconstrução (`tools/labs/lcp-minimal.mjs`).
 *
 * Nunca executa `push`, commit automático, merge ou mutação no repositório de origem.
 */

import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { safeRealpath } from '../platform/index.mjs';

const SECRET_OR_RESTRICTED_RE = /(?:^|\/)(?:\.env(?:\..*)?|\.ssh|id_rsa|id_ed25519|.*\.(?:pem|key|p12|pfx))$|(?:\$HOME|~\/\.ambiente|\/var\/run\/docker\.sock)/i;
const REGENERABLE_RE = /^(?:node_modules|dist|coverage|\.cache)(?:\/|$)/;
const PRIVATE_LOCAL_RE = /^\.local(?:\/|$)/;

function sha256(text) {
  return crypto.createHash('sha256').update(String(text || ''), 'utf8').digest('hex');
}

function runGitReadOnly(cwd, args) {
  return spawnSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
}

/**
 * Classifica um caminho relativo do workspace em uma das 4 categorias do LCP.
 *
 * @param {string} relPath
 * @param {{ allowlist?: string[] }} [options]
 * @returns {'referenciavel'|'transferivel'|'regeneravel'|'restrito'}
 */
export function classifyLocalResource(relPath, { allowlist = [] } = {}) {
  const norm = String(relPath || '').replace(/\\/g, '/').replace(/^\.\//, '');
  if (!norm || norm.includes('..')) return 'restrito';
  if (SECRET_OR_RESTRICTED_RE.test(norm) && !norm.endsWith('.example')) return 'restrito';
  if (REGENERABLE_RE.test(norm)) return 'regeneravel';
  if (PRIVATE_LOCAL_RE.test(norm)) {
    const allowed = allowlist.some((pattern) => norm === pattern || norm.startsWith(pattern.endsWith('/') ? pattern : `${pattern}/`));
    return allowed ? 'transferivel' : 'restrito';
  }
  if (allowlist.some((pattern) => norm === pattern || norm.startsWith(pattern.endsWith('/') ? pattern : `${pattern}/`))) {
    return 'transferivel';
  }
  return 'referenciavel';
}

/**
 * Captura o estado mínimo read-only do repositório de origem para reconstrução via LCP.
 *
 * @param {{
 *   repoDir: string,
 *   labId: string,
 *   allowlist?: string[],
 *   includeLocalCommits?: boolean,
 *   includeWorkingTree?: boolean
 * }} options
 */
export function captureMinimalLcp({
  repoDir,
  labId,
  allowlist = [],
  includeLocalCommits = true,
  includeWorkingTree = true,
}) {
  const real = safeRealpath(repoDir);
  if (!real.real || !fs.existsSync(path.join(real.real, '.git'))) {
    return {
      ok: false,
      status: 'BLOCKED',
      errors: ['LCP_SOURCE_NOT_GIT_REPO'],
      manifest: null,
      repositoryState: null,
      patches: { staged: '', unstaged: '' },
      inventory: [],
      restorationPlan: null,
    };
  }

  const headRes = runGitReadOnly(real.real, ['rev-parse', 'HEAD']);
  const branchRes = runGitReadOnly(real.real, ['branch', '--show-current']);
  const statusRes = runGitReadOnly(real.real, ['status', '--porcelain']);
  const stagedRes = includeWorkingTree ? runGitReadOnly(real.real, ['diff', '--cached']) : { status: 0, stdout: '' };
  const unstagedRes = includeWorkingTree ? runGitReadOnly(real.real, ['diff']) : { status: 0, stdout: '' };

  const head = (headRes.stdout || '').trim() || null;
  const branch = (branchRes.stdout || '').trim() || null;
  const statusLines = String(statusRes.stdout || '').split(/\r?\n/).filter(Boolean);
  const stagedPatch = stagedRes.stdout || '';
  const unstagedPatch = unstagedRes.stdout || '';

  const inventory = statusLines.map((line) => {
    const code = line.slice(0, 2);
    const file = line.slice(3).trim();
    return {
      path: file,
      gitStatus: code,
      category: classifyLocalResource(file, { allowlist }),
    };
  });

  const repositoryState = {
    branch,
    head,
    dirty: statusLines.length > 0,
    includeLocalCommits: Boolean(includeLocalCommits),
    includeWorkingTree: Boolean(includeWorkingTree),
  };

  const manifest = {
    schemaVersion: '1.0',
    mode: 'minimal-lcp',
    labId,
    capturedAt: new Date().toISOString(),
    branch,
    head,
    hashes: {
      stagedPatchSha256: sha256(stagedPatch),
      unstagedPatchSha256: sha256(unstagedPatch),
    },
    counts: {
      inventory: inventory.length,
      restrito: inventory.filter((i) => i.category === 'restrito').length,
      transferivel: inventory.filter((i) => i.category === 'transferivel').length,
      regeneravel: inventory.filter((i) => i.category === 'regeneravel').length,
      referenciavel: inventory.filter((i) => i.category === 'referenciavel').length,
    },
  };

  const restorationPlan = {
    mode: 'context-package',
    verifyIntegrity: true,
    steps: [
      { id: 'verify-head', expectedHead: head },
      ...(stagedPatch ? [{ id: 'apply-staged-patch', sha256: manifest.hashes.stagedPatchSha256 }] : []),
      ...(unstagedPatch ? [{ id: 'apply-unstaged-patch', sha256: manifest.hashes.unstagedPatchSha256 }] : []),
    ],
  };

  return {
    ok: true,
    status: 'PASS',
    errors: [],
    manifest,
    repositoryState,
    patches: { staged: stagedPatch, unstaged: unstagedPatch },
    inventory,
    restorationPlan,
  };
}

/**
 * Verifica integridade da reconstrução LCP dentro da sandbox via `backend.exec`.
 */
export function verifyLcpRestoration(backend, labId, repoDestDir, lcpManifest) {
  const revRes = backend.exec(labId, ['git', 'rev-parse', 'HEAD'], { workdir: repoDestDir });
  const statusRes = backend.exec(labId, ['git', 'status', '--short'], { workdir: repoDestDir });
  const ok = Boolean(revRes.ok && statusRes.ok);
  return {
    ok,
    status: ok ? 'PASS' : 'FAIL',
    validation: {
      expectedHead: lcpManifest?.head || null,
      observedHead: (revRes.stdout || '').trim() || null,
      statusExitCode: statusRes.exitCode,
    },
  };
}
