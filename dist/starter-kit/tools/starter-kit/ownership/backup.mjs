/**
 * @fileoverview Gestão de hashes SHA-256, slugs determinísticos e backups reversíveis do Starter Kit.
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  assertConfinedPath,
  resolveXdgDirs,
  validateSafeId,
  writeFileAtomic,
} from '../../platform/index.mjs';

/**
 * Calcula o hash SHA-256 hexadecimal de um arquivo.
 *
 * @param {string} filePath Caminho absoluto do arquivo.
 * @returns {string} Hash SHA-256 em hexadecimal.
 */
export function sha256File(filePath) {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

/**
 * Deriva um identificador e slug determinístico para o diretório do projeto.
 *
 * @param {string} root Caminho absoluto da raiz do projeto.
 * @returns {{ name: string, slug: string, shortSlug: string }} Metadados do slug derivado.
 */
export function deriveProjectSlug(root) {
  const base = path.basename(root) || 'project';
  const hash = crypto.createHash('sha256').update(root).digest('hex').slice(0, 8);
  const slug = base
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'project';
  return { name: base, slug: `${slug}-${hash}`, shortSlug: slug };
}

/**
 * Resolve o diretório raiz onde os backups do projeto consumidor serão armazenados.
 *
 * @param {string} targetRoot Raiz real do projeto consumidor.
 * @param {string|null|undefined} explicitBackupDir Diretório explícito opcional.
 * @returns {string} Caminho absoluto do diretório de backups.
 */
export function resolveBackupRoot(targetRoot, explicitBackupDir) {
  if (explicitBackupDir) return path.resolve(explicitBackupDir);
  const { slug } = deriveProjectSlug(targetRoot);
  const { stateHome } = resolveXdgDirs();
  return path.join(stateHome, 'dev-base', 'backups', slug);
}

/**
 * Salva um snapshot reversível dos arquivos que serão modificados ou removidos.
 *
 * @param {string} targetRoot Raiz do projeto consumidor.
 * @param {string} backupRoot Diretório raiz de backups.
 * @param {string[]} relPaths Caminhos relativos ao `targetRoot` a preservar.
 * @returns {{ backupId: string, backupDir: string }} Identificador e diretório do backup criado.
 */
export function saveBackupSnapshot(targetRoot, backupRoot, relPaths) {
  const backupId = new Date().toISOString().replace(/[:.]/g, '-');
  const backupDir = assertConfinedPath(backupRoot, backupId);
  fs.mkdirSync(backupDir, { recursive: true, mode: 0o700 });
  const records = [];
  for (const rel of relPaths) {
    const abs = assertConfinedPath(targetRoot, rel);
    const existed = fs.existsSync(abs);
    if (existed) {
      const dst = assertConfinedPath(path.join(backupDir, 'files'), rel);
      fs.mkdirSync(path.dirname(dst), { recursive: true, mode: 0o700 });
      fs.copyFileSync(abs, dst);
    }
    records.push({ rel, existed });
  }
  writeFileAtomic(
    path.join(backupDir, 'backup-meta.json'),
    `${JSON.stringify({ backupId, targetRoot, createdAt: new Date().toISOString(), files: records }, null, 2)}\n`,
    { mode: 0o600, dirMode: 0o700 },
  );
  return { backupId, backupDir };
}

/**
 * Restaura um snapshot de backup previamente salvo validando `backupId` contra traversal.
 *
 * @param {{ targetRoot: string, backupRoot: string, backupId: string }} options Parâmetros da restauração.
 * @returns {object} Resultado da operação de rollback.
 */
export function restoreBackup({ targetRoot, backupRoot, backupId }) {
  let safeId;
  try {
    safeId = validateSafeId(backupId);
  } catch (err) {
    return { ok: false, status: 'FAIL', mode: 'rollback', errors: [err.message] };
  }

  const backupDir = assertConfinedPath(backupRoot, safeId);
  const metaPath = path.join(backupDir, 'backup-meta.json');
  if (!fs.existsSync(metaPath)) {
    return { ok: false, status: 'FAIL', mode: 'rollback', errors: [`BACKUP_NOT_FOUND:${safeId}`] };
  }
  const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
  const restored = [];
  for (const item of meta.files || []) {
    const dst = assertConfinedPath(targetRoot, item.rel);
    if (item.existed) {
      const src = assertConfinedPath(path.join(backupDir, 'files'), item.rel);
      fs.mkdirSync(path.dirname(dst), { recursive: true });
      fs.copyFileSync(src, dst);
      restored.push({ path: item.rel, op: 'RESTORED' });
    } else if (fs.existsSync(dst)) {
      fs.rmSync(dst, { force: true });
      restored.push({ path: item.rel, op: 'REMOVED_ADDED_FILE' });
    }
  }
  return { ok: true, status: 'PASS', mode: 'rollback', backupId: safeId, targetRoot, restored };
}
