/**
 * @fileoverview Detecção somente leitura de repositório Git vs worktree secundário (`worktree.mjs`).
 */

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

export function inspectGitState(dirPath) {
  const gitMarker = path.join(dirPath, '.git');
  if (!fs.existsSync(gitMarker)) {
    return { isGit: false, isWorktree: false, branch: null, hasCommits: false, dirty: false };
  }

  const revCommon = spawnSync('git', ['rev-parse', '--git-common-dir'], { cwd: dirPath, encoding: 'utf8' });
  const revDir = spawnSync('git', ['rev-parse', '--git-dir'], { cwd: dirPath, encoding: 'utf8' });
  if (revCommon.status !== 0 || revDir.status !== 0) {
    return { isGit: true, isWorktree: false, branch: null, hasCommits: false, dirty: false };
  }

  const commonAbs = path.resolve(dirPath, revCommon.stdout.trim());
  const gitDirAbs = path.resolve(dirPath, revDir.stdout.trim());
  const isWorktree = commonAbs !== gitDirAbs;

  const headRes = spawnSync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { cwd: dirPath, encoding: 'utf8' });
  const logRes = spawnSync('git', ['rev-parse', '--verify', 'HEAD'], { cwd: dirPath, encoding: 'utf8' });
  const statusRes = spawnSync('git', ['status', '--porcelain'], { cwd: dirPath, encoding: 'utf8' });

  return {
    isGit: true,
    isWorktree,
    commonGitDir: isWorktree ? commonAbs : null,
    branch: headRes.status === 0 ? headRes.stdout.trim() : null,
    hasCommits: logRes.status === 0,
    dirty: statusRes.status === 0 ? statusRes.stdout.trim().length > 0 : false,
  };
}
