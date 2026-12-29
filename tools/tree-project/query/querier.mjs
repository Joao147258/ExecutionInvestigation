/**
 * @fileoverview Consultas seletivas e projeções planejadas sobre o TreeProject (`query/querier.mjs`, TP-06).
 */

import crypto from 'node:crypto';
import path from 'node:path';
import { classifyResource } from '../classification/classifier.mjs';
import { TREE_SCHEMA_VERSION } from '../contracts/model.mjs';
import { diffTreeSnapshots } from '../diff/differ.mjs';

function makeNodeId(relPath) {
  if (!relPath || relPath === '.') return 'node:root';
  const digest = crypto.createHash('sha256').update(relPath).digest('hex').slice(0, 12);
  return `node:${digest}`;
}

function matchWildcard(text, pattern) {
  const hay = String(text || '').toLowerCase();
  const pat = String(pattern || '').trim().toLowerCase();
  if (!pat) return true;
  if (!pat.includes('*')) return hay.includes(pat);
  const parts = pat.split('*').filter(Boolean);
  let cursor = 0;
  for (const part of parts) {
    const idx = hay.indexOf(part, cursor);
    if (idx === -1) return false;
    cursor = idx + part.length;
  }
  if (!pat.startsWith('*') && parts.length > 0 && !hay.startsWith(parts[0])) return false;
  if (!pat.endsWith('*') && parts.length > 0 && !hay.endsWith(parts[parts.length - 1])) return false;
  return true;
}

function buildSummary(nodes) {
  const byClassification = {};
  const byType = {};
  for (const n of nodes) {
    byClassification[n.classification] = (byClassification[n.classification] || 0) + 1;
    byType[n.type] = (byType[n.type] || 0) + 1;
  }
  return { totalNodes: nodes.length, byClassification, byType };
}

function normalizeFilterArray(val) {
  if (!val) return null;
  if (Array.isArray(val)) return val.map((v) => String(v).trim()).filter(Boolean);
  return String(val).split(',').map((v) => v.trim()).filter(Boolean);
}

/**
 * Executa consulta seletiva e determinística sobre nós de uma árvore ou snapshot.
 *
 * @param {object} treeOrSnapshot Resultado de `scanProjectTree` ou snapshot carregado.
 * @param {object} [filters] Filtros (`classification`, `type`, `pathPrefix`, `extension`, `gitStatus`, `maxDepth`, `minDepth`, `namePattern`).
 * @returns {object} Subconjunto de nós compatíveis e resumo agregado.
 */
export function queryProjectTree(treeOrSnapshot, filters = {}) {
  if (!treeOrSnapshot?.ok || !Array.isArray(treeOrSnapshot.nodes)) {
    return { ok: false, status: 'BLOCKED', errors: ['INVALID_TREE_OR_SNAPSHOT'] };
  }

  const classifications = normalizeFilterArray(filters.classification);
  const types = normalizeFilterArray(filters.type);
  const gitStatuses = normalizeFilterArray(filters.gitStatus);
  const pathPrefix = typeof filters.pathPrefix === 'string' && filters.pathPrefix.trim()
    ? filters.pathPrefix.trim().replace(/\\/g, '/').replace(/^\/+|\/+$/g, '')
    : null;
  const extension = typeof filters.extension === 'string' && filters.extension.trim()
    ? (filters.extension.trim().startsWith('.') ? filters.extension.trim().toLowerCase() : `.${filters.extension.trim().toLowerCase()}`)
    : null;
  const maxDepth = filters.maxDepth !== undefined && filters.maxDepth !== null && filters.maxDepth !== ''
    ? Number(filters.maxDepth)
    : null;
  const minDepth = filters.minDepth !== undefined && filters.minDepth !== null && filters.minDepth !== ''
    ? Number(filters.minDepth)
    : null;
  const namePattern = typeof filters.namePattern === 'string' && filters.namePattern.trim()
    ? filters.namePattern.trim()
    : null;

  const matched = treeOrSnapshot.nodes.filter((node) => {
    if (!node || node.path === '.') return false;
    if (classifications && !classifications.includes(node.classification)) return false;
    if (types && !types.includes(node.type)) return false;
    if (gitStatuses && !gitStatuses.includes(node.gitStatus)) return false;
    if (pathPrefix && node.path !== pathPrefix && !node.path.startsWith(`${pathPrefix}/`)) return false;
    if (extension && (node.type !== 'file' || !node.name.toLowerCase().endsWith(extension))) return false;
    if (maxDepth !== null && Number.isFinite(maxDepth) && node.depth > maxDepth) return false;
    if (minDepth !== null && Number.isFinite(minDepth) && node.depth < minDepth) return false;
    if (namePattern && !matchWildcard(node.name, namePattern)) return false;
    return true;
  });

  return {
    ok: true,
    status: 'PASS',
    totalScanned: treeOrSnapshot.nodes.length,
    matchedCount: matched.length,
    filters: {
      classification: classifications,
      type: types,
      pathPrefix,
      extension,
      gitStatus: gitStatuses,
      maxDepth,
      minDepth,
      namePattern,
    },
    summary: buildSummary(matched),
    nodes: matched,
  };
}

function normalizeRelPath(p) {
  return String(p || '').trim().replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
}

/**
 * Gera uma projeção planejada não mutante (`perspective: 'planned'`) sobre uma árvore base.
 *
 * @param {object} baseTreeOrSnapshot Árvore ou snapshot base.
 * @param {object} [planOps] Operações planejadas (`add`, `remove`, `move`).
 * @returns {object} Árvore projetada com `structuralHash` e `diffFromBase`.
 */
export function projectPlannedTree(baseTreeOrSnapshot, planOps = {}) {
  if (!baseTreeOrSnapshot?.ok || !Array.isArray(baseTreeOrSnapshot.nodes)) {
    return { ok: false, status: 'BLOCKED', errors: ['INVALID_BASE_TREE'] };
  }

  const nodeMap = new Map();
  for (const n of baseTreeOrSnapshot.nodes) {
    nodeMap.set(n.path, { ...n });
  }

  const removals = Array.isArray(planOps.remove) ? planOps.remove : [];
  for (const rawPath of removals) {
    const target = normalizeRelPath(rawPath);
    if (!target) continue;
    for (const key of [...nodeMap.keys()]) {
      if (key === target || key.startsWith(`${target}/`)) {
        nodeMap.delete(key);
      }
    }
  }

  const moves = Array.isArray(planOps.move) ? planOps.move : [];
  for (const mv of moves) {
    const from = normalizeRelPath(mv?.from);
    const to = normalizeRelPath(mv?.to);
    if (!from || !to) continue;
    const existing = nodeMap.get(from);
    if (!existing) continue;
    nodeMap.delete(from);
    const parts = to.split('/');
    const name = parts[parts.length - 1];
    const parentRel = parts.length > 1 ? parts.slice(0, -1).join('/') : '.';
    const cls = classifyResource({ relPath: to, name, type: existing.type });
    nodeMap.set(to, {
      ...existing,
      id: makeNodeId(to),
      path: to,
      parentId: makeNodeId(parentRel),
      name,
      depth: parts.length,
      classification: cls.classification,
      classificationOrigin: cls.origin,
      origin: 'planned-projection',
    });
  }

  const additions = Array.isArray(planOps.add) ? planOps.add : [];
  for (const item of additions) {
    const rel = normalizeRelPath(typeof item === 'string' ? item : item?.path);
    if (!rel) continue;
    const type = typeof item === 'object' && item?.type === 'directory' ? 'directory' : 'file';
    const parts = rel.split('/');
    const name = parts[parts.length - 1];
    const parentRel = parts.length > 1 ? parts.slice(0, -1).join('/') : '.';
    const cls = classifyResource({ relPath: rel, name, type });
    nodeMap.set(rel, {
      id: makeNodeId(rel),
      path: rel,
      parentId: makeNodeId(parentRel),
      name,
      type,
      depth: parts.length,
      classification: (typeof item === 'object' && item?.classification) || cls.classification,
      classificationOrigin: (typeof item === 'object' && item?.classification) ? 'explicit' : cls.origin,
      gitStatus: 'untracked',
      size: typeof item === 'object' && typeof item?.size === 'number' ? item.size : null,
      contentHash: typeof item === 'object' && item?.contentHash ? item.contentHash : null,
      origin: 'planned-projection',
    });
  }

  const nodes = [...nodeMap.values()].sort((a, b) => a.path.localeCompare(b.path, 'en'));
  const summary = buildSummary(nodes);
  const mode = baseTreeOrSnapshot.scope?.mode || baseTreeOrSnapshot.mode || 'working-tree';
  const scopeRel = baseTreeOrSnapshot.scope?.subpath || baseTreeOrSnapshot.scopeRel || '.';
  const structuralHash = crypto
    .createHash('sha256')
    .update(JSON.stringify({ schemaVersion: TREE_SCHEMA_VERSION, mode, scopeRel, nodes }))
    .digest('hex');

  const projected = {
    ok: true,
    status: 'PASS',
    perspective: 'planned',
    schemaVersion: baseTreeOrSnapshot.schemaVersion || TREE_SCHEMA_VERSION,
    project: baseTreeOrSnapshot.project || null,
    scope: baseTreeOrSnapshot.scope || { mode, subpath: scopeRel },
    structuralHash,
    summary,
    nodes,
  };

  projected.diffFromBase = diffTreeSnapshots(baseTreeOrSnapshot, projected);
  return projected;
}
