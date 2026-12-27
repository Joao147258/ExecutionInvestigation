/**
 * @fileoverview Provisionamento declarativo Git dentro da sandbox (`tools/labs/git-provisioner.mjs`).
 *
 * Regras:
 * - Executa apenas dentro da sandbox via `backend.exec(...)` com arrays de argumentos estruturados.
 * - Nunca inclui alterações locais não commitadas automaticamente e nunca realiza `git push`.
 * - Detecta conflitos de merge, executa `git merge --abort` e reporta estrutura de conflito.
 */

import path from 'node:path';

const SAFE_REF_PATTERN = /^[a-zA-Z0-9._\/-]+$/;
const SAFE_SUBDIR_PATTERN = /^[a-zA-Z0-9._-]+(?:\/[a-zA-Z0-9._-]+)*$/;

function validateRef(ref) {
  if (typeof ref !== 'string' || !ref.trim() || !SAFE_REF_PATTERN.test(ref.trim()) || ref.includes('..')) {
    throw new Error(`INVALID_GIT_REF:${ref}`);
  }
  return ref.trim();
}

function validateSubdir(subdir) {
  if (typeof subdir !== 'string' || !SAFE_SUBDIR_PATTERN.test(subdir) || subdir.includes('..')) {
    throw new Error(`INVALID_DEST_SUBDIR:${subdir}`);
  }
  return subdir;
}

function validateRepoSource(source) {
  if (typeof source !== 'string' || !source.trim() || /[;&|`$<>]/.test(source)) {
    throw new Error(`INVALID_REPO_SOURCE:${source}`);
  }
  if (/\$\{[A-Z0-9_]+\}/.test(source)) {
    throw new Error(`UNRESOLVED_REPO_SOURCE:${source}`);
  }
  return source.trim();
}

function validateOptionalRemoteUrl(remoteUrl) {
  if (remoteUrl === undefined || remoteUrl === null || String(remoteUrl).trim() === '') return null;
  const val = String(remoteUrl).trim();
  if (/[;&|`$<>]/.test(val) || /\$\{[A-Z0-9_]+\}/.test(val)) {
    throw new Error(`INVALID_REMOTE_URL:${val}`);
  }
  return val;
}

/**
 * Gera plano determinístico de clone, checkout, merge experimental e verificação.
 *
 * @param {{
 *   repositories: Array<{ id: string, role: string, source: string, ref?: string, destSubdir: string, remoteUrl?: string, bundlePath?: string }>,
 *   merges?: Array<{ targetRepoId: string, sourceRef: string, strategy?: string }>,
 *   workspaceRoot?: string
 * }} options
 */
export function planGitProvisioning({ repositories = [], merges = [], workspaceRoot = '/workspace/repos' }) {
  const steps = [];
  const repoMap = new Map();

  for (const repo of repositories) {
    const source = validateRepoSource(repo.source);
    const subdir = validateSubdir(repo.destSubdir);
    const ref = validateRef(repo.ref || 'main');
    const destDir = path.posix.join(workspaceRoot, subdir);
    const remoteUrl = validateOptionalRemoteUrl(repo.remoteUrl);
    const bundlePath = typeof repo.bundlePath === 'string' && repo.bundlePath.startsWith('/') ? repo.bundlePath : null;
    repoMap.set(repo.id, { ...repo, source, ref, destDir, remoteUrl, bundlePath });

    steps.push({
      id: `clone:${repo.id}`,
      type: 'clone',
      repoId: repo.id,
      role: repo.role,
      workdir: workspaceRoot,
      destDir,
      argv: ['git', 'clone', '--branch', ref, bundlePath || source, destDir],
    });

    if (bundlePath) {
      steps.push({
        id: `cleanup-bundle:${repo.id}`,
        type: 'cleanup',
        repoId: repo.id,
        workdir: workspaceRoot,
        argv: ['rm', '-f', bundlePath],
      });
      steps.push({
        id: `sanitize-origin:${repo.id}`,
        type: 'remote',
        repoId: repo.id,
        workdir: destDir,
        argv: remoteUrl
          ? ['git', '-C', destDir, 'remote', 'set-url', 'origin', remoteUrl]
          : ['git', '-C', destDir, 'remote', 'remove', 'origin'],
      });
    }
  }

  for (const merge of merges) {
    const target = repoMap.get(merge.targetRepoId);
    if (!target) {
      throw new Error(`UNKNOWN_MERGE_TARGET:${merge.targetRepoId}`);
    }
    const sourceRef = validateRef(merge.sourceRef);
    const strategy = merge.strategy || 'experimental';
    const argv = ['git', 'merge', '--no-edit'];
    if (strategy === 'ff-only') argv.push('--ff-only');
    else argv.push('--no-ff');
    argv.push(sourceRef);

    steps.push({
      id: `merge:${merge.targetRepoId}:${sourceRef}`,
      type: 'merge',
      repoId: merge.targetRepoId,
      sourceRef,
      strategy,
      workdir: target.destDir,
      argv,
    });
  }

  for (const repo of repoMap.values()) {
    steps.push({
      id: `verify:${repo.id}`,
      type: 'verify',
      repoId: repo.id,
      workdir: repo.destDir,
      argv: ['git', 'status', '--short', '--branch'],
    });
  }

  return {
    ok: true,
    pushForbidden: true,
    workspaceRoot,
    repositoriesCount: repositories.length,
    mergesCount: merges.length,
    steps,
  };
}

/**
 * Executa o plano Git exclusivamente dentro da sandbox via `backend.exec`.
 *
 * @param {object} backend
 * @param {string} sandboxName
 * @param {ReturnType<typeof planGitProvisioning>} plan
 */
export function executeGitProvisioning(backend, sandboxName, plan) {
  const operations = [];
  const conflicts = [];

  for (const step of plan.steps) {
    const res = backend.exec(sandboxName, step.argv, { workdir: step.workdir, timeoutMs: 60000 });
    operations.push({
      id: step.id,
      type: step.type,
      repoId: step.repoId,
      ok: res.ok,
      exitCode: res.exitCode,
      timedOut: Boolean(res.timedOut),
    });

    if (!res.ok) {
      const combined = `${res.stdout || ''}\n${res.stderr || ''}`;
      if (step.type === 'merge' && /CONFLICT|Automatic merge failed/i.test(combined)) {
        backend.exec(sandboxName, ['git', 'merge', '--abort'], { workdir: step.workdir, timeoutMs: 10000 });
        conflicts.push({
          repoId: step.repoId,
          sourceRef: step.sourceRef,
          reason: 'MERGE_CONFLICT',
          aborted: true,
          detail: combined.trim().slice(0, 500),
        });
        return {
          ok: false,
          status: 'CONFLICT',
          operations,
          conflicts,
          error: `MERGE_CONFLICT:${step.repoId}:${step.sourceRef}`,
        };
      }
      return {
        ok: false,
        status: res.timedOut ? 'TIMEOUT' : 'FAIL',
        operations,
        conflicts,
        error: `${step.id}:${res.stderr || res.error || `EXIT_${res.exitCode}`}`,
      };
    }
  }

  return {
    ok: true,
    status: 'PASS',
    operations,
    conflicts,
  };
}
