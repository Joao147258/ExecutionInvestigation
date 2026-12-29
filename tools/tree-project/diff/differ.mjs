/**
 * @fileoverview Comparador estrutural determinístico entre snapshots/árvores do TreeProject (`diff/differ.mjs`, TP-05).
 */

function indexNodesByPath(treeOrSnapshot) {
  const map = new Map();
  for (const node of treeOrSnapshot?.nodes || []) {
    if (!node || !node.path || node.path === '.') continue;
    map.set(node.path, node);
  }
  return map;
}

function summarizeNode(node) {
  return {
    path: node.path,
    name: node.name,
    type: node.type,
    classification: node.classification,
    size: node.size ?? null,
    contentHash: node.contentHash ?? null,
    gitStatus: node.gitStatus || 'unknown',
  };
}

/**
 * Compara dois snapshots ou resultados de `scanProjectTree` e detecta adições, remoções,
 * modificações e movimentações (por `contentHash` ou fallback `name` + `size`).
 *
 * @param {object} baseSnapshot Árvore ou snapshot base.
 * @param {object} targetSnapshot Árvore ou snapshot alvo.
 * @returns {object} Relatório estruturado de diff.
 */
export function diffTreeSnapshots(baseSnapshot, targetSnapshot) {
  if (!baseSnapshot?.ok || !Array.isArray(baseSnapshot.nodes)) {
    return { ok: false, status: 'BLOCKED', errors: ['INVALID_BASE_SNAPSHOT'] };
  }
  if (!targetSnapshot?.ok || !Array.isArray(targetSnapshot.nodes)) {
    return { ok: false, status: 'BLOCKED', errors: ['INVALID_TARGET_SNAPSHOT'] };
  }

  const baseMap = indexNodesByPath(baseSnapshot);
  const targetMap = indexNodesByPath(targetSnapshot);

  const rawRemoved = [];
  const rawAdded = [];
  const modified = [];
  let unchangedCount = 0;

  for (const [nodePath, baseNode] of baseMap.entries()) {
    const targetNode = targetMap.get(nodePath);
    if (!targetNode) {
      rawRemoved.push(baseNode);
      continue;
    }

    const changedFields = [];
    if (baseNode.type !== targetNode.type) changedFields.push('type');
    if (baseNode.classification !== targetNode.classification) changedFields.push('classification');
    if (baseNode.size !== targetNode.size) changedFields.push('size');
    if (baseNode.contentHash && targetNode.contentHash && baseNode.contentHash !== targetNode.contentHash) {
      changedFields.push('contentHash');
    } else if (baseNode.gitStatus !== targetNode.gitStatus) {
      changedFields.push('gitStatus');
    }

    if (changedFields.length > 0) {
      modified.push({
        path: nodePath,
        changedFields,
        before: summarizeNode(baseNode),
        after: summarizeNode(targetNode),
      });
    } else {
      unchangedCount += 1;
    }
  }

  for (const [nodePath, targetNode] of targetMap.entries()) {
    if (!baseMap.has(nodePath)) {
      rawAdded.push(targetNode);
    }
  }

  // Detecção determinística de movimentações entre removidos e adicionados
  const moved = [];
  const matchedRemoved = new Set();
  const matchedAdded = new Set();

  // Passo 1: correspondência exata por contentHash não nulo
  for (let i = 0; i < rawRemoved.length; i += 1) {
    const r = rawRemoved[i];
    if (!r.contentHash || r.type !== 'file') continue;
    for (let j = 0; j < rawAdded.length; j += 1) {
      if (matchedAdded.has(j)) continue;
      const a = rawAdded[j];
      if (a.type === 'file' && a.contentHash === r.contentHash) {
        moved.push({
          from: r.path,
          to: a.path,
          type: a.type,
          matchBasis: 'contentHash',
          before: summarizeNode(r),
          after: summarizeNode(a),
        });
        matchedRemoved.add(i);
        matchedAdded.add(j);
        break;
      }
    }
  }

  // Passo 2: fallback por name + size para arquivos sem contentHash
  for (let i = 0; i < rawRemoved.length; i += 1) {
    if (matchedRemoved.has(i)) continue;
    const r = rawRemoved[i];
    if (r.type !== 'file' || r.size == null) continue;
    for (let j = 0; j < rawAdded.length; j += 1) {
      if (matchedAdded.has(j)) continue;
      const a = rawAdded[j];
      if (a.type === 'file' && a.name === r.name && a.size === r.size) {
        moved.push({
          from: r.path,
          to: a.path,
          type: a.type,
          matchBasis: 'name+size',
          before: summarizeNode(r),
          after: summarizeNode(a),
        });
        matchedRemoved.add(i);
        matchedAdded.add(j);
        break;
      }
    }
  }

  const removed = rawRemoved
    .filter((_, idx) => !matchedRemoved.has(idx))
    .map(summarizeNode)
    .sort((a, b) => a.path.localeCompare(b.path, 'en'));

  const added = rawAdded
    .filter((_, idx) => !matchedAdded.has(idx))
    .map(summarizeNode)
    .sort((a, b) => a.path.localeCompare(b.path, 'en'));

  moved.sort((a, b) => a.from.localeCompare(b.from, 'en'));
  modified.sort((a, b) => a.path.localeCompare(b.path, 'en'));

  const identical = added.length === 0 && removed.length === 0 && modified.length === 0 && moved.length === 0;

  return {
    ok: true,
    status: 'PASS',
    identical,
    baseSnapshotId: baseSnapshot.snapshotId || null,
    targetSnapshotId: targetSnapshot.snapshotId || null,
    baseStructuralHash: baseSnapshot.structuralHash || null,
    targetStructuralHash: targetSnapshot.structuralHash || null,
    summary: {
      added: added.length,
      removed: removed.length,
      modified: modified.length,
      moved: moved.length,
      unchanged: unchangedCount,
    },
    added,
    removed,
    modified,
    moved,
  };
}
