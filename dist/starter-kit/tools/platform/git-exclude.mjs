/**
 * @fileoverview Gerenciamento determinístico de `.git/info/exclude` (`git-exclude.mjs`).
 *
 * Responsabilidade:
 * Configurar exclusões locais da máquina/repositório em `.git/info/exclude` sem
 * poluir o `.gitignore` público, preservando regras preexistentes, suportando
 * Git worktrees via `git rev-parse --git-path info/exclude` e operando de forma
 * idempotente e segura (escrita atômica).
 *
 * Notas operacionais:
 * - Regras em `.git/info/exclude` não são transferidas por `git clone`.
 * - Git worktrees compartilham o mesmo arquivo `info/exclude` do repositório comum.
 * - Nunca utiliza `assume-unchanged` ou `skip-worktree`, nem altera config global do Git.
 */

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { assertConfinedPath, safeRealpath, writeFileAtomic } from './fs-safe.mjs';

export const BEGIN_MARKER = '# BEGIN dev-base-local-exclude';
export const END_MARKER = '# END dev-base-local-exclude';

export const DEFAULT_LOCAL_EXCLUDE_RULES = [
  '.local/',
  '*.local.*',
  '.vscode/settings.local.json',
  '.idea/',
];

/**
 * Localiza o caminho efetivo de `info/exclude` via Git (suportando worktrees).
 *
 * @param {string} repoRoot
 * @returns {{ ok: boolean, isGit: boolean, isWorktree: boolean, excludePath: string|null, error: string|null }}
 */
export function resolveGitExcludePath(repoRoot) {
  const realCheck = safeRealpath(repoRoot);
  if (!realCheck.real) {
    return { ok: false, isGit: false, isWorktree: false, excludePath: null, error: `TARGET_NOT_FOUND:${realCheck.status}` };
  }
  const root = realCheck.real;

  const insideRes = spawnSync('git', ['rev-parse', '--is-inside-work-tree'], { cwd: root, encoding: 'utf8' });
  if (insideRes.error || insideRes.status !== 0 || insideRes.stdout.trim() !== 'true') {
    return { ok: false, isGit: false, isWorktree: false, excludePath: null, error: 'NOT_A_GIT_REPOSITORY' };
  }

  const excludeRes = spawnSync('git', ['rev-parse', '--git-path', 'info/exclude'], { cwd: root, encoding: 'utf8' });
  if (excludeRes.status !== 0 || !excludeRes.stdout.trim()) {
    return { ok: false, isGit: true, isWorktree: false, excludePath: null, error: 'GIT_EXCLUDE_PATH_FAILED' };
  }

  const commonRes = spawnSync('git', ['rev-parse', '--git-common-dir'], { cwd: root, encoding: 'utf8' });
  const gitDirRes = spawnSync('git', ['rev-parse', '--git-dir'], { cwd: root, encoding: 'utf8' });
  const isWorktree =
    commonRes.status === 0 &&
    gitDirRes.status === 0 &&
    path.resolve(root, commonRes.stdout.trim()) !== path.resolve(root, gitDirRes.stdout.trim());

  const excludePath = path.resolve(root, excludeRes.stdout.trim());
  // Em worktrees, o common-dir fica no repo principal, mas sempre dentro do commonDir
  const commonBase = commonRes.status === 0 ? path.resolve(root, commonRes.stdout.trim()) : path.join(root, '.git');
  assertConfinedPath(commonBase, excludePath);

  return { ok: true, isGit: true, isWorktree, excludePath, error: null };
}

function stripManagedBlock(lines) {
  const out = [];
  let inBlock = false;
  for (const line of lines) {
    if (line.trim() === BEGIN_MARKER) {
      inBlock = true;
      continue;
    }
    if (line.trim() === END_MARKER) {
      inBlock = false;
      continue;
    }
    if (!inBlock) out.push(line);
  }
  return out;
}

function computeExcludeContent(existingRaw, desiredRules) {
  const rawLines = existingRaw ? existingRaw.split(/\r?\n/) : [];
  // Remove trailing single empty element from trailing newline
  if (rawLines.length > 0 && rawLines[rawLines.length - 1] === '') {
    rawLines.pop();
  }

  const preservedLines = stripManagedBlock(rawLines);
  const existingRuleSet = new Set(
    preservedLines
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith('#')),
  );

  const uniqueDesired = [];
  const seenDesired = new Set();
  for (const r of desiredRules) {
    const clean = String(r || '').trim();
    if (!clean || seenDesired.has(clean) || existingRuleSet.has(clean)) continue;
    seenDesired.add(clean);
    uniqueDesired.push(clean);
  }

  const blockLines = uniqueDesired.length > 0
    ? [BEGIN_MARKER, ...uniqueDesired, END_MARKER]
    : [];

  const nextLines = [...preservedLines];
  if (blockLines.length > 0) {
    if (nextLines.length > 0 && nextLines[nextLines.length - 1].trim() !== '') {
      nextLines.push('');
    }
    nextLines.push(...blockLines);
  }

  const nextContent = nextLines.length > 0 ? `${nextLines.join('\n')}\n` : '';
  return {
    nextContent,
    addedRules: uniqueDesired,
    changed: nextContent !== existingRaw,
  };
}

/**
 * Simula (somente leitura) as alterações em `.git/info/exclude`.
 *
 * @param {{ target: string, rules?: string[] }} options
 */
export function planLocalExclude({ target, rules = DEFAULT_LOCAL_EXCLUDE_RULES }) {
  const loc = resolveGitExcludePath(target);
  if (!loc.ok || !loc.excludePath) {
    return {
      ok: false,
      status: 'BLOCKED',
      mode: 'plan',
      isGit: loc.isGit,
      isWorktree: loc.isWorktree,
      excludePath: null,
      addedRules: [],
      changed: false,
      errors: [loc.error],
    };
  }

  const existingRaw = fs.existsSync(loc.excludePath) ? fs.readFileSync(loc.excludePath, 'utf8') : '';
  const { nextContent, addedRules, changed } = computeExcludeContent(existingRaw, rules);

  return {
    ok: true,
    status: 'PASS',
    mode: 'plan',
    isGit: true,
    isWorktree: loc.isWorktree,
    excludePath: loc.excludePath,
    addedRules,
    changed,
    preview: nextContent,
    errors: [],
  };
}

/**
 * Aplica regras locais em `.git/info/exclude` de forma idempotente e atômica.
 *
 * @param {{ target: string, rules?: string[] }} options
 */
export function applyLocalExclude({ target, rules = DEFAULT_LOCAL_EXCLUDE_RULES }) {
  const plan = planLocalExclude({ target, rules });
  if (!plan.ok || !plan.excludePath) {
    return { ...plan, mode: 'apply' };
  }

  if (plan.changed) {
    writeFileAtomic(plan.excludePath, plan.preview, { mode: 0o644, dirMode: 0o755 });
  }

  return {
    ok: true,
    status: 'PASS',
    mode: 'apply',
    isGit: true,
    isWorktree: plan.isWorktree,
    excludePath: plan.excludePath,
    addedRules: plan.addedRules,
    changed: plan.changed,
    errors: [],
  };
}
