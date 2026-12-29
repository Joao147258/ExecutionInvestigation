/**
 * @fileoverview Persistência e identidade determinística de snapshots do TreeProject (`snapshots/store.mjs`, TP-04).
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { assertConfinedPath, writeFileAtomic } from '../../platform/index.mjs';
import { TREE_COLLECTOR_VERSION, TREE_SCHEMA_VERSION } from '../contracts/model.mjs';

/** Versão do schema de snapshot persistido. */
export const SNAPSHOT_SCHEMA_VERSION = '1.0';

function computeSnapshotId({ structuralHash, mode, scopeRel }) {
  const digest = crypto
    .createHash('sha256')
    .update(JSON.stringify({ snapshotSchemaVersion: SNAPSHOT_SCHEMA_VERSION, structuralHash, mode, scopeRel }))
    .digest('hex')
    .slice(0, 16);
  return `snap:${digest}`;
}

function snapshotFileName(snapshotId) {
  return `${String(snapshotId).replace(/[^a-zA-Z0-9._-]/g, '-')}.json`;
}

/**
 * Constrói um snapshot versionado e imutável a partir do resultado de `scanProjectTree`.
 *
 * @param {object} scanResult Resultado bem-sucedido de `scanProjectTree`.
 * @param {object} [options] Opções de metadados (`label`, `createdAt`, `metadata`).
 * @returns {object} Snapshot estruturado ou objeto de erro `BLOCKED`.
 */
export function createTreeSnapshot(scanResult, options = {}) {
  if (!scanResult || !scanResult.ok || !Array.isArray(scanResult.nodes)) {
    return {
      ok: false,
      status: 'BLOCKED',
      errors: ['INVALID_SCAN_RESULT_FOR_SNAPSHOT'],
    };
  }

  const mode = scanResult.scope?.mode || 'working-tree';
  const scopeRel = scanResult.scope?.subpath || '.';
  const structuralHash = String(scanResult.structuralHash || '');
  const snapshotId = computeSnapshotId({ structuralHash, mode, scopeRel });

  return {
    ok: true,
    status: 'PASS',
    snapshotSchemaVersion: SNAPSHOT_SCHEMA_VERSION,
    treeSchemaVersion: scanResult.schemaVersion || TREE_SCHEMA_VERSION,
    collectorVersion: scanResult.collectorVersion || TREE_COLLECTOR_VERSION,
    snapshotId,
    structuralHash,
    label: typeof options.label === 'string' && options.label.trim() ? options.label.trim() : null,
    createdAt: typeof options.createdAt === 'string' && options.createdAt.trim()
      ? options.createdAt.trim()
      : new Date().toISOString(),
    project: scanResult.project || null,
    git: scanResult.git || { isGit: Boolean(scanResult.project?.isGit), branch: scanResult.project?.branch || null, head: scanResult.project?.head || null },
    mode,
    scopeRel,
    scope: scanResult.scope || { mode, subpath: scopeRel },
    summary: scanResult.summary || { totalNodes: scanResult.nodes.length, byClassification: {}, byType: {} },
    nodes: scanResult.nodes,
    metadata: options.metadata && typeof options.metadata === 'object' ? options.metadata : {},
  };
}

/**
 * Persiste um snapshot em `<storeDir>/<snapshotId>.json` de forma atômica e atualiza `index.json`.
 *
 * @param {object} snapshot Snapshot criado por `createTreeSnapshot`.
 * @param {{ storeDir: string }} options Diretório de armazenamento confinado.
 * @returns {object} Resultado da persistência com `snapshotId` e `filePath`.
 */
export function saveTreeSnapshot(snapshot, options = {}) {
  if (!snapshot || !snapshot.ok || !snapshot.snapshotId) {
    return { ok: false, status: 'BLOCKED', errors: ['INVALID_SNAPSHOT'] };
  }
  const storeDir = typeof options.storeDir === 'string' && options.storeDir.trim()
    ? path.resolve(options.storeDir.trim())
    : null;
  if (!storeDir) {
    return { ok: false, status: 'BLOCKED', errors: ['MISSING_STORE_DIR'] };
  }

  fs.mkdirSync(storeDir, { recursive: true, mode: 0o700 });
  const fileName = snapshotFileName(snapshot.snapshotId);
  let targetFile;
  try {
    targetFile = assertConfinedPath(storeDir, fileName);
  } catch (err) {
    return { ok: false, status: 'BLOCKED', errors: [`UNSAFE_SNAPSHOT_PATH:${err.message}`] };
  }

  writeFileAtomic(targetFile, `${JSON.stringify(snapshot, null, 2)}\n`);

  const indexPath = assertConfinedPath(storeDir, 'index.json');
  let indexData = { schemaVersion: SNAPSHOT_SCHEMA_VERSION, snapshots: [] };
  if (fs.existsSync(indexPath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(indexPath, 'utf8'));
      if (parsed && Array.isArray(parsed.snapshots)) {
        indexData = parsed;
      }
    } catch {
      indexData = { schemaVersion: SNAPSHOT_SCHEMA_VERSION, snapshots: [] };
    }
  }

  const entry = {
    snapshotId: snapshot.snapshotId,
    fileName,
    structuralHash: snapshot.structuralHash,
    mode: snapshot.mode,
    scopeRel: snapshot.scopeRel,
    label: snapshot.label || null,
    createdAt: snapshot.createdAt,
    totalNodes: snapshot.summary?.totalNodes ?? snapshot.nodes?.length ?? 0,
  };

  const filtered = indexData.snapshots.filter((s) => s.snapshotId !== snapshot.snapshotId);
  filtered.push(entry);
  filtered.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  indexData.snapshots = filtered;
  writeFileAtomic(indexPath, `${JSON.stringify(indexData, null, 2)}\n`);

  return {
    ok: true,
    status: 'PASS',
    snapshotId: snapshot.snapshotId,
    filePath: targetFile,
    indexPath,
  };
}

/**
 * Lista os snapshots salvos no diretório `storeDir`.
 *
 * @param {{ storeDir: string }} options Diretório de armazenamento.
 * @returns {object} Lista ordenada de metadados de snapshots.
 */
export function listTreeSnapshots(options = {}) {
  const storeDir = typeof options.storeDir === 'string' && options.storeDir.trim()
    ? path.resolve(options.storeDir.trim())
    : null;
  if (!storeDir) {
    return { ok: false, status: 'BLOCKED', errors: ['MISSING_STORE_DIR'], snapshots: [] };
  }
  if (!fs.existsSync(storeDir)) {
    return { ok: true, status: 'PASS', storeDir, snapshots: [] };
  }

  const indexPath = path.join(storeDir, 'index.json');
  if (fs.existsSync(indexPath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(indexPath, 'utf8'));
      if (parsed && Array.isArray(parsed.snapshots)) {
        return { ok: true, status: 'PASS', storeDir, snapshots: parsed.snapshots };
      }
    } catch {
      // Fallback para varredura direta
    }
  }

  const snapshots = [];
  for (const name of fs.readdirSync(storeDir).sort()) {
    if (!name.startsWith('snap-') || !name.endsWith('.json')) continue;
    try {
      const data = JSON.parse(fs.readFileSync(path.join(storeDir, name), 'utf8'));
      snapshots.push({
        snapshotId: data.snapshotId,
        fileName: name,
        structuralHash: data.structuralHash,
        mode: data.mode,
        scopeRel: data.scopeRel,
        label: data.label || null,
        createdAt: data.createdAt,
        totalNodes: data.summary?.totalNodes ?? data.nodes?.length ?? 0,
      });
    } catch {
      // Ignora arquivo corrompido na listagem
    }
  }
  snapshots.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  return { ok: true, status: 'PASS', storeDir, snapshots };
}

/**
 * Carrega um snapshot por `snapshotId`, `'latest'` ou caminho `.json`.
 *
 * @param {{ storeDir?: string, snapshotIdOrPath: string }} options Parâmetros de busca.
 * @returns {object} Snapshot carregado ou erro `BLOCKED`.
 */
export function loadTreeSnapshot(options = {}) {
  const ref = typeof options.snapshotIdOrPath === 'string' ? options.snapshotIdOrPath.trim() : '';
  if (!ref) {
    return { ok: false, status: 'BLOCKED', errors: ['MISSING_SNAPSHOT_REF'] };
  }

  let targetFile = null;
  if (ref.endsWith('.json') || ref.includes('/') || ref.includes('\\')) {
    targetFile = path.resolve(ref);
  } else {
    const storeDir = typeof options.storeDir === 'string' && options.storeDir.trim()
      ? path.resolve(options.storeDir.trim())
      : null;
    if (!storeDir) {
      return { ok: false, status: 'BLOCKED', errors: ['MISSING_STORE_DIR'] };
    }
    if (ref === 'latest') {
      const listRes = listTreeSnapshots({ storeDir });
      if (!listRes.ok || listRes.snapshots.length === 0) {
        return { ok: false, status: 'BLOCKED', errors: ['NO_SNAPSHOTS_FOUND'] };
      }
      targetFile = assertConfinedPath(storeDir, listRes.snapshots[0].fileName);
    } else {
      const normalizedFile = snapshotFileName(ref);
      try {
        targetFile = assertConfinedPath(storeDir, normalizedFile);
      } catch (err) {
        return { ok: false, status: 'BLOCKED', errors: [`UNSAFE_SNAPSHOT_REF:${err.message}`] };
      }
    }
  }

  if (!fs.existsSync(targetFile)) {
    return { ok: false, status: 'BLOCKED', errors: [`SNAPSHOT_NOT_FOUND:${ref}`] };
  }

  try {
    const parsed = JSON.parse(fs.readFileSync(targetFile, 'utf8'));
    if (!parsed || !Array.isArray(parsed.nodes)) {
      return { ok: false, status: 'BLOCKED', errors: [`INVALID_SNAPSHOT_FORMAT:${ref}`] };
    }
    return { ...parsed, ok: true, status: 'PASS', loadedFrom: targetFile };
  } catch (err) {
    return { ok: false, status: 'BLOCKED', errors: [`INVALID_SNAPSHOT_JSON:${err.message}`] };
  }
}
