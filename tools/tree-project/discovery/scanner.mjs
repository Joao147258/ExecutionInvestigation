/**
 * @fileoverview Scanner determinístico da árvore física de projetos (`discovery/scanner.mjs`).
 */

import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { assertConfinedPath, safeRealpath } from '../../platform/index.mjs';
import { inspectGitState } from '../../projects/index.mjs';
import { classifyResource } from '../classification/classifier.mjs';
import {
  TREE_COLLECTOR_VERSION,
  TREE_SCHEMA_VERSION,
  validateTreeOptions,
} from '../contracts/model.mjs';
import { createExclusionMatcher } from './exclusions.mjs';

function makeNodeId(relPath) {
  if (!relPath || relPath === '.') return 'node:root';
  const digest = crypto.createHash('sha256').update(relPath).digest('hex').slice(0, 12);
  return `node:${digest}`;
}

function hashFileContent(filePath) {
  const buf = fs.readFileSync(filePath);
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function collectGitPorcelainMap(rootDir) {
  const res = spawnSync('git', ['-C', rootDir, 'status', '--porcelain=v1', '-z'], {
    encoding: 'utf8',
    timeout: 8000,
    maxBuffer: 10 * 1024 * 1024,
  });
  const map = new Map();
  if (res.status !== 0 || !res.stdout) return map;
  const entries = res.stdout.split('\0').filter(Boolean);
  for (let i = 0; i < entries.length; i += 1) {
    const entry = entries[i];
    if (entry.length < 4) continue;
    const code = entry.slice(0, 2);
    const filePart = entry.slice(3).replace(/\\/g, '/');
    if (code === '??') {
      map.set(filePart, 'untracked');
    } else if (code.includes('D')) {
      map.set(filePart, 'deleted');
    } else {
      map.set(filePart, 'modified');
    }
    if (code.startsWith('R') || code.startsWith('C')) {
      i += 1;
    }
  }
  return map;
}

function resolveGitStatus(relPath, isGit, porcelainMap, defaultStatus = 'tracked') {
  if (!isGit) return 'unknown';
  if (porcelainMap.has(relPath)) return porcelainMap.get(relPath);
  return defaultStatus;
}

function ensureDirAncestors(relPath, nodeMap, rootName, isGit, porcelainMap, classificationRules) {
  const parts = relPath.split('/').filter(Boolean);
  let acc = '';
  for (let i = 0; i < parts.length - 1; i += 1) {
    const part = parts[i];
    acc = acc ? `${acc}/${part}` : part;
    if (!nodeMap.has(acc)) {
      const parentRel = i === 0 ? '.' : parts.slice(0, i).join('/');
      const cls = classifyResource({ relPath: acc, name: part, type: 'directory', rules: classificationRules });
      nodeMap.set(acc, {
        id: makeNodeId(acc),
        path: acc,
        parentId: makeNodeId(parentRel),
        name: part,
        type: 'directory',
        depth: i + 1,
        classification: cls.classification,
        classificationOrigin: cls.origin,
        gitStatus: isGit ? 'tracked' : 'unknown',
        size: null,
        contentHash: null,
        origin: 'git-ls-files',
      });
    }
  }
}

function buildSummaryCounts(nodes) {
  const byClassification = {};
  const byType = {};
  for (const n of nodes) {
    byClassification[n.classification] = (byClassification[n.classification] || 0) + 1;
    byType[n.type] = (byType[n.type] || 0) + 1;
  }
  return {
    totalNodes: nodes.length,
    byClassification,
    byType,
  };
}

function computeStructuralHash({ mode, scopeRel, nodes }) {
  const canonical = nodes.map((n) => ({
    id: n.id,
    path: n.path,
    parentId: n.parentId,
    name: n.name,
    type: n.type,
    depth: n.depth,
    classification: n.classification,
    gitStatus: n.gitStatus,
    size: n.size,
    contentHash: n.contentHash,
  }));
  return crypto
    .createHash('sha256')
    .update(JSON.stringify({ schemaVersion: TREE_SCHEMA_VERSION, mode, scopeRel, nodes: canonical }))
    .digest('hex');
}

/**
 * Descobre e constrói a representação estrutural determinística de um projeto.
 *
 * @param {object} options Opções de descoberta (`target`, `mode`, `subpath`, `maxDepth`, `includePrivate`, `includeHashes`, `excludePatterns`, `classificationRules`).
 * @returns {object} Resultado estruturado com árvore, nós, resumo, identidade estrutural e avisos.
 */
export function scanProjectTree(options = {}) {
  const validation = validateTreeOptions(options);
  if (!validation.ok) {
    return {
      ok: false,
      status: 'BLOCKED',
      schemaVersion: TREE_SCHEMA_VERSION,
      collectorVersion: TREE_COLLECTOR_VERSION,
      errors: validation.errors,
      warnings: [],
    };
  }

  const opts = validation.normalized;
  const realRootRes = safeRealpath(opts.target);
  if (!realRootRes.real) {
    return {
      ok: false,
      status: 'BLOCKED',
      schemaVersion: TREE_SCHEMA_VERSION,
      collectorVersion: TREE_COLLECTOR_VERSION,
      errors: [`TARGET_UNREACHABLE:${realRootRes.status}`],
      warnings: [],
    };
  }

  const rootDir = realRootRes.real;
  if (!fs.statSync(rootDir).isDirectory()) {
    return {
      ok: false,
      status: 'BLOCKED',
      schemaVersion: TREE_SCHEMA_VERSION,
      collectorVersion: TREE_COLLECTOR_VERSION,
      errors: ['TARGET_NOT_DIRECTORY'],
      warnings: [],
    };
  }

  let scopeDir = rootDir;
  let scopeRel = '.';
  if (opts.subpath) {
    try {
      scopeDir = assertConfinedPath(rootDir, opts.subpath);
    } catch (err) {
      return {
        ok: false,
        status: 'BLOCKED',
        schemaVersion: TREE_SCHEMA_VERSION,
        collectorVersion: TREE_COLLECTOR_VERSION,
        errors: [`INVALID_SCOPE_SUBPATH:${err.message}`],
        warnings: [],
      };
    }
    if (!fs.existsSync(scopeDir)) {
      return {
        ok: false,
        status: 'FAIL',
        schemaVersion: TREE_SCHEMA_VERSION,
        collectorVersion: TREE_COLLECTOR_VERSION,
        errors: [`SCOPE_PATH_NOT_FOUND:${opts.subpath}`],
        warnings: [],
      };
    }
    scopeRel = path.relative(rootDir, scopeDir).replace(/\\/g, '/') || '.';
  }

  const gitInfo = inspectGitState(rootDir);
  const isGit = Boolean(gitInfo.isGit);
  if (opts.mode === 'versioned' && !isGit) {
    return {
      ok: false,
      status: 'BLOCKED',
      schemaVersion: TREE_SCHEMA_VERSION,
      collectorVersion: TREE_COLLECTOR_VERSION,
      errors: ['VERSIONED_MODE_REQUIRES_GIT_REPO'],
      warnings: [],
    };
  }

  const matcher = createExclusionMatcher({
    includePrivate: opts.includePrivate,
    excludePatterns: opts.excludePatterns,
  });
  const classificationRules = Array.isArray(options.classificationRules) ? options.classificationRules : [];
  const porcelainMap = isGit ? collectGitPorcelainMap(rootDir) : new Map();
  const warnings = [];
  const projectName = path.basename(rootDir) || 'project';

  const nodeMap = new Map();
  nodeMap.set('.', {
    id: 'node:root',
    path: '.',
    parentId: null,
    name: projectName,
    type: 'project',
    depth: 0,
    classification: 'configuration',
    classificationOrigin: 'convention',
    gitStatus: isGit ? 'tracked' : 'unknown',
    size: null,
    contentHash: null,
    origin: opts.mode === 'versioned' ? 'git-ls-files' : 'filesystem',
  });

  if (opts.mode === 'versioned') {
    const lsArgs = ['-C', rootDir, 'ls-files', '-z'];
    if (scopeRel !== '.') lsArgs.push('--', scopeRel);
    const lsRes = spawnSync('git', lsArgs, {
      encoding: 'utf8',
      timeout: 10000,
      maxBuffer: 20 * 1024 * 1024,
    });
    if (lsRes.status !== 0) {
      return {
        ok: false,
        status: 'FAIL',
        schemaVersion: TREE_SCHEMA_VERSION,
        collectorVersion: TREE_COLLECTOR_VERSION,
        errors: [`GIT_LS_FILES_FAILED:${(lsRes.stderr || '').trim()}`],
        warnings,
      };
    }

    const trackedFiles = (lsRes.stdout || '').split('\0').filter(Boolean).map((f) => f.replace(/\\/g, '/')).sort((a, b) => a.localeCompare(b, 'en'));
    for (const rel of trackedFiles) {
      const name = path.posix.basename(rel);
      if (matcher.shouldExclude(rel, name, false)) continue;
      const depth = rel.split('/').length;
      if (opts.maxDepth !== null && depth > opts.maxDepth) continue;
      ensureDirAncestors(rel, nodeMap, projectName, isGit, porcelainMap, classificationRules);
      const abs = path.join(rootDir, rel);
      let size = null;
      let type = 'file';
      let contentHash = null;
      try {
        const st = fs.lstatSync(abs);
        if (st.isSymbolicLink()) type = 'symlink';
        else if (st.isDirectory()) type = 'submodule';
        else if (st.isFile()) {
          size = st.size;
          if (opts.includeHashes) contentHash = hashFileContent(abs);
        }
      } catch {
        // arquivo deletado no working tree mas ainda no index
      }
      const parentRel = path.posix.dirname(rel);
      const cls = classifyResource({ relPath: rel, name, type, rules: classificationRules });
      nodeMap.set(rel, {
        id: makeNodeId(rel),
        path: rel,
        parentId: makeNodeId(parentRel),
        name,
        type,
        depth,
        classification: cls.classification,
        classificationOrigin: cls.origin,
        gitStatus: resolveGitStatus(rel, isGit, porcelainMap, 'tracked'),
        size,
        contentHash,
        origin: 'git-ls-files',
      });
    }
  } else {
    const walkDir = (absDir, currentRel, depth) => {
      if (opts.maxDepth !== null && depth > opts.maxDepth) return;
      const entries = fs.readdirSync(absDir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name, 'en'));
      for (const entry of entries) {
        const rel = currentRel === '.' ? entry.name : `${currentRel}/${entry.name}`;
        const abs = path.join(absDir, entry.name);
        let st;
        try {
          st = fs.lstatSync(abs);
        } catch {
          continue;
        }
        const isSymlink = st.isSymbolicLink();
        const isDir = !isSymlink && st.isDirectory();

        if (matcher.shouldExclude(rel, entry.name, isDir)) {
          continue;
        }

        if (isSymlink) {
          const targetReal = safeRealpath(abs);
          const insideRoot =
            targetReal.real &&
            (targetReal.real === rootDir || targetReal.real.startsWith(`${rootDir}${path.sep}`));
          if (!insideRoot) {
            warnings.push(`EXTERNAL_SYMLINK_SKIPPED:${rel}`);
            continue;
          }
        }

        const nodeType = isSymlink ? 'symlink' : isDir ? 'directory' : 'file';
        const cls = classifyResource({ relPath: rel, name: entry.name, type: nodeType, rules: classificationRules });
        const parentRel = currentRel === '.' ? '.' : currentRel;
        const size = nodeType === 'file' ? st.size : null;
        const contentHash = nodeType === 'file' && opts.includeHashes ? hashFileContent(abs) : null;

        nodeMap.set(rel, {
          id: makeNodeId(rel),
          path: rel,
          parentId: makeNodeId(parentRel),
          name: entry.name,
          type: nodeType,
          depth,
          classification: cls.classification,
          classificationOrigin: cls.origin,
          gitStatus: resolveGitStatus(rel, isGit, porcelainMap, 'tracked'),
          size,
          contentHash,
          origin: 'filesystem',
        });

        if (isDir) {
          walkDir(abs, rel, depth + 1);
        }
      }
    };

    if (scopeRel !== '.') {
      ensureDirAncestors(scopeRel, nodeMap, projectName, isGit, porcelainMap, classificationRules);
      const scopeStat = fs.lstatSync(scopeDir);
      const scopeName = path.posix.basename(scopeRel);
      const scopeIsDir = scopeStat.isDirectory();
      const cls = classifyResource({ relPath: scopeRel, name: scopeName, type: scopeIsDir ? 'directory' : 'file', rules: classificationRules });
      const parentRel = path.posix.dirname(scopeRel);
      const baseDepth = scopeRel.split('/').length;
      nodeMap.set(scopeRel, {
        id: makeNodeId(scopeRel),
        path: scopeRel,
        parentId: makeNodeId(parentRel),
        name: scopeName,
        type: scopeIsDir ? 'directory' : 'file',
        depth: baseDepth,
        classification: cls.classification,
        classificationOrigin: cls.origin,
        gitStatus: resolveGitStatus(scopeRel, isGit, porcelainMap, 'tracked'),
        size: scopeIsDir ? null : scopeStat.size,
        contentHash: !scopeIsDir && opts.includeHashes ? hashFileContent(scopeDir) : null,
        origin: 'filesystem',
      });
      if (scopeIsDir) {
        walkDir(scopeDir, scopeRel, baseDepth + 1);
      }
    } else {
      walkDir(rootDir, '.', 1);
    }
  }

  const nodes = [...nodeMap.values()].sort((a, b) => {
    if (a.path === '.') return -1;
    if (b.path === '.') return 1;
    return a.path.localeCompare(b.path, 'en');
  });

  const structuralHash = computeStructuralHash({ mode: opts.mode, scopeRel, nodes });

  return {
    ok: true,
    status: 'PASS',
    schemaVersion: TREE_SCHEMA_VERSION,
    collectorVersion: TREE_COLLECTOR_VERSION,
    project: {
      name: projectName,
      isGit,
      branch: gitInfo.branch || null,
      head: gitInfo.head || null,
    },
    scope: {
      mode: opts.mode,
      subpath: scopeRel,
      maxDepth: opts.maxDepth,
      includeHashes: opts.includeHashes,
      exclusions: matcher.activeRules,
    },
    structuralHash,
    summary: buildSummaryCounts(nodes),
    nodes,
    warnings,
    errors: [],
  };
}
