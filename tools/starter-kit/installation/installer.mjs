/**
 * @fileoverview Instalador, atualizador seguro, rollback e removedor composável do Starter Kit.
 */

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  applyLocalExclude,
  assertConfinedPath,
  safeRealpath,
  writeFileAtomic,
} from '../../platform/index.mjs';
import { parseModules, resolveModuleDependencies, selectModuleEntries } from '../composition/modules.mjs';
import { DEV_BASE_CONFIG_NAME, LOCAL_MANIFEST_NAME, VALID_MODULES } from '../contracts/constants.mjs';
import { loadDistributionManifest, resolveDistSourceRoot } from '../distribution/builder.mjs';
import { migrateLocalManifest } from '../migration/manifest-migrator.mjs';
import {
  deriveProjectSlug,
  resolveBackupRoot,
  restoreBackup,
  saveBackupSnapshot,
  sha256File,
} from '../ownership/backup.mjs';

const DEFAULT_SOURCE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

/**
 * Executa o ciclo de vida do Starter Kit em um diretório-alvo (`plan`, `apply`, `update`, `rollback`, `remove`).
 *
 * @param {object} options Parâmetros de execução do instalador.
 * @returns {object} Relatório estruturado da operação com status, ações, conflitos e backupId.
 */
export function runStarterKitInit(options) {
  const {
    target,
    mode = 'plan',
    modules: rawModules = null,
    gitInit = false,
    force = false,
    sourceRoot: explicitSource = null,
    backupDir: explicitBackupDir = null,
    rollbackId = null,
  } = options;

  const realCheck = safeRealpath(target);
  if (!realCheck.real) {
    return { ok: false, status: 'BLOCKED', mode, errors: [`WORKSPACE_UNREACHABLE:${realCheck.status}`] };
  }
  const targetRoot = realCheck.real;
  const backupRoot = resolveBackupRoot(targetRoot, explicitBackupDir);

  if (mode === 'rollback') {
    if (!rollbackId) {
      return { ok: false, status: 'FAIL', mode, errors: ['ROLLBACK_ID_REQUIRED'] };
    }
    return restoreBackup({ targetRoot, backupRoot, backupId: rollbackId });
  }

  const localManifestPath = path.join(targetRoot, LOCAL_MANIFEST_NAME);
  const existingLocalManifest = fs.existsSync(localManifestPath)
    ? migrateLocalManifest(JSON.parse(fs.readFileSync(localManifestPath, 'utf8')))
    : null;

  if (mode === 'remove') {
    if (!existingLocalManifest) {
      return {
        ok: true,
        status: 'PASS',
        mode: 'remove',
        targetRoot,
        removed: [],
        preservedScaffold: true,
      };
    }
    const managedPaths = Object.keys(existingLocalManifest.managedFiles || {});
    const backup = saveBackupSnapshot(targetRoot, backupRoot, [...managedPaths, LOCAL_MANIFEST_NAME, DEV_BASE_CONFIG_NAME]);
    const removed = [];
    for (const rel of managedPaths) {
      const abs = assertConfinedPath(targetRoot, rel);
      if (fs.existsSync(abs)) {
        fs.rmSync(abs, { force: true });
        removed.push(rel);
      }
    }
    for (const metaFile of [LOCAL_MANIFEST_NAME, DEV_BASE_CONFIG_NAME]) {
      const abs = assertConfinedPath(targetRoot, metaFile);
      if (fs.existsSync(abs)) {
        fs.rmSync(abs, { force: true });
        removed.push(metaFile);
      }
    }
    return {
      ok: true,
      status: 'PASS',
      mode: 'remove',
      targetRoot,
      backupId: backup.backupId,
      removed,
      preservedScaffold: true,
    };
  }

  const requestedModules = rawModules
    ? parseModules(rawModules)
    : (existingLocalManifest?.modules || ['base', 'validation']);

  const invalidModules = requestedModules.filter((m) => !VALID_MODULES.has(m));
  if (invalidModules.length > 0) {
    return { ok: false, status: 'FAIL', mode, errors: [`INVALID_MODULES:${invalidModules.join(',')}`] };
  }

  const depRes = resolveModuleDependencies(requestedModules);
  const modules = depRes.resolvedModules;
  const warnings = depRes.warnings;
  const distRoot = resolveDistSourceRoot(explicitSource, DEFAULT_SOURCE_ROOT);
  const distRes = loadDistributionManifest(distRoot);
  if (!distRes.ok) {
    return { ok: false, status: 'BLOCKED', mode, errors: [distRes.error] };
  }

  const entries = selectModuleEntries(distRes.manifest, modules);

  for (const entry of entries) {
    const srcAbs = assertConfinedPath(distRoot, entry.srcRel);
    if (!fs.existsSync(srcAbs) || sha256File(srcAbs) !== entry.sha256) {
      return {
        ok: false,
        status: 'BLOCKED',
        mode,
        errors: [`DIST_INTEGRITY_MISMATCH:${entry.srcRel}`],
      };
    }
  }

  const actions = [];
  const conflicts = [];

  for (const entry of entries) {
    const destAbs = assertConfinedPath(targetRoot, entry.destRel);
    const exists = fs.existsSync(destAbs);

    if (entry.ownership === 'scaffold') {
      actions.push({
        path: entry.destRel,
        module: entry.module,
        ownership: 'scaffold',
        op: exists ? 'SKIP_EXISTING_SCAFFOLD' : 'CREATE_SCAFFOLD',
      });
    } else {
      if (!exists) {
        actions.push({
          path: entry.destRel,
          module: entry.module,
          ownership: 'managed',
          op: 'INSTALL_MANAGED',
        });
      } else {
        const diskHash = sha256File(destAbs);
        const recordedHash = existingLocalManifest?.managedFiles?.[entry.destRel]?.sha256 || null;
        if (diskHash === entry.sha256) {
          actions.push({
            path: entry.destRel,
            module: entry.module,
            ownership: 'managed',
            op: 'UNCHANGED_MANAGED',
          });
        } else if (mode === 'update' && recordedHash && diskHash !== recordedHash && !force) {
          conflicts.push({
            path: entry.destRel,
            reason: 'LOCAL_MODIFICATION_DETECTED',
            recordedHash,
            diskHash,
          });
          actions.push({
            path: entry.destRel,
            module: entry.module,
            ownership: 'managed',
            op: 'CONFLICT_LOCAL_MODIFICATION',
          });
        } else if (mode === 'apply' && !existingLocalManifest && !force) {
          conflicts.push({
            path: entry.destRel,
            reason: 'EXISTING_UNMANAGED_FILE',
            diskHash,
          });
          actions.push({
            path: entry.destRel,
            module: entry.module,
            ownership: 'managed',
            op: 'CONFLICT_UNMANAGED_FILE',
          });
        } else {
          actions.push({
            path: entry.destRel,
            module: entry.module,
            ownership: 'managed',
            op: 'UPDATE_MANAGED',
          });
        }
      }
    }
  }

  if (mode === 'plan') {
    return {
      ok: conflicts.length === 0,
      status: conflicts.length === 0 ? 'PASS' : 'FAIL',
      mode: 'plan',
      targetRoot,
      coreVersion: distRes.manifest.coreVersion,
      requestedModules,
      modules,
      autoAddedModules: depRes.autoAddedModules,
      gitInit: Boolean(gitInit),
      actions,
      conflicts,
      warnings,
    };
  }

  if (conflicts.length > 0) {
    return {
      ok: false,
      status: 'FAIL',
      mode,
      targetRoot,
      modules,
      conflicts,
      warnings,
      errors: conflicts.map((c) => `${c.reason}:${c.path}`),
    };
  }

  const touchedPaths = [
    ...actions.filter((a) => a.op !== 'SKIP_EXISTING_SCAFFOLD' && a.op !== 'UNCHANGED_MANAGED').map((a) => a.path),
    LOCAL_MANIFEST_NAME,
    DEV_BASE_CONFIG_NAME,
  ];
  const backup = saveBackupSnapshot(targetRoot, backupRoot, [...new Set(touchedPaths)]);

  try {
    if (gitInit && !fs.existsSync(path.join(targetRoot, '.git'))) {
      const gRes = spawnSync('git', ['init', '-q'], { cwd: targetRoot, encoding: 'utf8' });
      if (gRes.status !== 0) {
        throw new Error(`GIT_INIT_FAILED:${(gRes.stderr || '').trim()}`);
      }
    }

    let localExclude = null;
    if (fs.existsSync(path.join(targetRoot, '.git'))) {
      localExclude = applyLocalExclude({ target: targetRoot });
    }

    const managedFiles = { ...(existingLocalManifest?.managedFiles || {}) };
    const { shortSlug } = deriveProjectSlug(targetRoot);

    for (const entry of entries) {
      const act = actions.find((a) => a.path === entry.destRel);
      const dstAbs = assertConfinedPath(targetRoot, entry.destRel);
      if (!act || act.op === 'SKIP_EXISTING_SCAFFOLD' || act.op === 'UNCHANGED_MANAGED') {
        if (entry.ownership === 'managed' && fs.existsSync(dstAbs)) {
          managedFiles[entry.destRel] = { module: entry.module, sha256: sha256File(dstAbs) };
        }
        continue;
      }

      const srcAbs = assertConfinedPath(distRoot, entry.srcRel);
      fs.mkdirSync(path.dirname(dstAbs), { recursive: true });
      fs.copyFileSync(srcAbs, dstAbs);

      if (entry.ownership === 'managed') {
        managedFiles[entry.destRel] = {
          module: entry.module,
          sha256: sha256File(dstAbs),
        };
      }
    }

    if (modules.includes('containers')) {
      const composePath = assertConfinedPath(targetRoot, 'compose.yaml');
      const composeAct = actions.find((a) => a.path === 'compose.yaml');
      if (composeAct?.op === 'CREATE_SCAFFOLD' && fs.existsSync(composePath)) {
        const raw = fs.readFileSync(composePath, 'utf8');
        writeFileAtomic(composePath, raw.replace(/^name:\s+project-harness$/m, `name: ${shortSlug}`), { mode: 0o644, dirMode: 0o755 });
      }
    }

    const devBaseConfigPath = path.join(targetRoot, DEV_BASE_CONFIG_NAME);
    if (!fs.existsSync(devBaseConfigPath)) {
      writeFileAtomic(
        devBaseConfigPath,
        `${JSON.stringify({ schemaVersion: '1.0', coreVersion: distRes.manifest.coreVersion, modules }, null, 2)}\n`,
        { mode: 0o644, dirMode: 0o755 },
      );
    } else if (mode === 'update') {
      const cur = JSON.parse(fs.readFileSync(devBaseConfigPath, 'utf8'));
      cur.coreVersion = distRes.manifest.coreVersion;
      cur.modules = modules;
      writeFileAtomic(devBaseConfigPath, `${JSON.stringify(cur, null, 2)}\n`, { mode: 0o644, dirMode: 0o755 });
    }

    const newLocalManifest = {
      schemaVersion: '1.0',
      coreVersion: distRes.manifest.coreVersion,
      modules,
      managedFiles,
      updatedAt: new Date().toISOString(),
    };
    writeFileAtomic(localManifestPath, `${JSON.stringify(newLocalManifest, null, 2)}\n`, { mode: 0o644, dirMode: 0o755 });

    return {
      ok: true,
      status: 'PASS',
      mode,
      targetRoot,
      coreVersion: distRes.manifest.coreVersion,
      requestedModules,
      modules,
      autoAddedModules: depRes.autoAddedModules,
      backupId: backup.backupId,
      localExclude,
      actions,
      warnings,
    };
  } catch (err) {
    restoreBackup({ targetRoot, backupRoot, backupId: backup.backupId });
    return {
      ok: false,
      status: 'FAIL',
      mode,
      targetRoot,
      rolledBack: true,
      backupId: backup.backupId,
      errors: [err.message],
    };
  }
}
