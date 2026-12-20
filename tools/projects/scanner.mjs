/**
 * @fileoverview Scanner somente leitura de projetos em raízes explícitas (`scanner.mjs`).
 */

import fs from 'node:fs';
import path from 'node:path';
import { inspectGitState } from './worktree.mjs';

function detectStacks(dirPath) {
  const stacks = [];
  if (fs.existsSync(path.join(dirPath, 'package.json'))) stacks.push('node');
  if (fs.existsSync(path.join(dirPath, 'Cargo.toml'))) stacks.push('rust');
  if (fs.existsSync(path.join(dirPath, 'pyproject.toml'))) stacks.push('python');
  if (fs.existsSync(path.join(dirPath, 'compose.yaml')) || fs.existsSync(path.join(dirPath, 'docker-compose.yml'))) {
    stacks.push('containers');
  }
  return stacks;
}

function inspectProjectDir(dirPath) {
  const git = inspectGitState(dirPath);
  const stacks = detectStacks(dirPath);
  const hasAgentsMd = fs.existsSync(path.join(dirPath, 'AGENTS.md'));
  const hasHooks = fs.existsSync(path.join(dirPath, '.agents', 'hooks.json'));
  const hasEhConfig = fs.existsSync(path.join(dirPath, 'execution-history.config.json'));
  const hasDevBaseConfig = fs.existsSync(path.join(dirPath, 'dev-base.config.json'));

  return {
    name: path.basename(dirPath),
    path: path.resolve(dirPath),
    git,
    stacks,
    manifests: {
      agentsMd: hasAgentsMd,
      hooksJson: hasHooks,
      executionHistoryConfig: hasEhConfig,
      devBaseConfig: hasDevBaseConfig,
    },
  };
}

export function scanProjectRoots(roots = []) {
  const discovered = [];
  const scannedRoots = [];

  for (const r of roots) {
    const resolvedRoot = path.resolve(r);
    if (!fs.existsSync(resolvedRoot) || !fs.statSync(resolvedRoot).isDirectory()) {
      scannedRoots.push({ root: resolvedRoot, exists: false, count: 0 });
      continue;
    }

    let count = 0;
    for (const entry of fs.readdirSync(resolvedRoot).sort()) {
      if (entry.startsWith('.')) continue;
      const full = path.join(resolvedRoot, entry);
      let st;
      try {
        st = fs.statSync(full);
      } catch {
        continue;
      }
      if (!st.isDirectory()) continue;
      discovered.push(inspectProjectDir(full));
      count += 1;
    }
    scannedRoots.push({ root: resolvedRoot, exists: true, count });
  }

  return {
    scannedRoots,
    projects: discovered,
  };
}
