#!/usr/bin/env node
/**
 * @fileoverview Instalador, atualizador seguro e removedor composável do Starter Kit.
 *
 * Modos:
 * - `--plan` (padrão): modo somente leitura no alvo; exibe arquivos scaffold/managed e conflitos.
 * - `--apply`: instala módulos selecionados (`--modules base,fma,containers,sandbox,validation,execution-history`),
 *   opcionalmente inicializa Git (`--git-init`), grava `.dev-base-manifest.json` e cria backup prévio.
 * - `--update`: atualiza apenas arquivos `managed` cujo SHA-256 local coincide com o registrado no manifesto;
 *   se detectar edição local, aborta com `LOCAL_MODIFICATION_DETECTED` (a menos que `--force` seja passado).
 *   Nunca sobrescreve arquivos `scaffold`.
 * - `--rollback <backupId>`: restaura arquivos a partir do backup salvo (validado contra traversal).
 * - `--remove`: remove apenas entradas `managed` e `.dev-base-manifest.json`, preservando `scaffold` e históricos.
 */

import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  applyLocalExclude,
  assertConfinedPath,
  getArgValue,
  resolveXdgDirs,
  safeRealpath,
  validateSafeId,
  writeFileAtomic,
} from '../../tools/platform/index.mjs';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_SOURCE_ROOT = path.resolve(SCRIPT_DIR, '../..');
const LOCAL_MANIFEST_NAME = '.dev-base-manifest.json';
const DEV_BASE_CONFIG_NAME = 'dev-base.config.json';
const VALID_MODULES = new Set(['base', 'fma', 'containers', 'sandbox', 'validation', 'execution-history']);
const MODULE_DEPENDENCIES = {
  fma: ['validation'],
  sandbox: ['validation'],
  'execution-history': ['validation'],
};

function sha256File(filePath) {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

function deriveProjectSlug(root) {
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

function resolveDistSourceRoot(explicitSource) {
  if (explicitSource) return path.resolve(explicitSource);
  const distCandidate = path.join(DEFAULT_SOURCE_ROOT, 'dist', 'starter-kit');
  if (fs.existsSync(path.join(distCandidate, 'distribution-manifest.json'))) {
    return distCandidate;
  }
  if (fs.existsSync(path.join(DEFAULT_SOURCE_ROOT, 'distribution-manifest.json'))) {
    return DEFAULT_SOURCE_ROOT;
  }
  return distCandidate;
}

function loadDistributionManifest(distRoot) {
  const manifestPath = path.join(distRoot, 'distribution-manifest.json');
  if (!fs.existsSync(manifestPath)) {
    return { ok: false, error: `DISTRIBUTION_MANIFEST_NOT_FOUND:${manifestPath}`, manifest: null };
  }
  try {
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    return { ok: true, error: null, manifest };
  } catch (err) {
    return { ok: false, error: `INVALID_DISTRIBUTION_MANIFEST:${err.message}`, manifest: null };
  }
}

function parseModules(rawModules) {
  if (!rawModules) return ['base', 'validation'];
  const list = rawModules
    .split(',')
    .map((m) => m.trim())
    .filter(Boolean);
  return [...new Set(list)];
}

function resolveModuleDependencies(modules) {
  const resolved = new Set(modules);
  const autoAdded = [];
  let changed = true;
  while (changed) {
    changed = false;
    for (const mod of [...resolved]) {
      for (const dep of MODULE_DEPENDENCIES[mod] || []) {
        if (!resolved.has(dep)) {
          resolved.add(dep);
          autoAdded.push(dep);
          changed = true;
        }
      }
    }
  }
  return {
    resolvedModules: [...resolved],
    autoAddedModules: autoAdded,
    warnings: autoAdded.map((dep) => `MODULE_DEPENDENCY_AUTO_ADDED:${dep}`),
  };
}

function migrateLocalManifest(manifest) {
  if (!manifest || typeof manifest !== 'object') return null;
  if (!manifest.schemaVersion || manifest.schemaVersion === '1.0') {
    return {
      schemaVersion: '1.0',
      coreVersion: manifest.coreVersion || '0.0.0',
      modules: Array.isArray(manifest.modules) ? manifest.modules : ['base', 'validation'],
      managedFiles: manifest.managedFiles && typeof manifest.managedFiles === 'object' ? manifest.managedFiles : {},
      updatedAt: manifest.updatedAt || null,
    };
  }
  return manifest;
}

function resolveBackupRoot(targetRoot, explicitBackupDir) {
  if (explicitBackupDir) return path.resolve(explicitBackupDir);
  const { slug } = deriveProjectSlug(targetRoot);
  const { stateHome } = resolveXdgDirs();
  return path.join(stateHome, 'dev-base', 'backups', slug);
}

function selectModuleEntries(manifest, modules) {
  const modSet = new Set(modules);
  const legacyExampleSkip = new Set(['SETUP.md', 'execution-history.config.example.json', '.agents/hooks.example.json']);
  const entries = [];
  for (const entry of manifest.files || []) {
    if (!modSet.has(entry.module)) continue;
    if (legacyExampleSkip.has(entry.path)) continue;
    const destRel = entry.targetPath || entry.path;
    entries.push({
      srcRel: entry.path,
      destRel,
      module: entry.module,
      ownership: entry.ownership || 'managed',
      sha256: entry.sha256,
    });
  }
  return entries;
}

function saveBackupSnapshot(targetRoot, backupRoot, relPaths) {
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

function restoreBackup({ targetRoot, backupRoot, backupId }) {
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

/**
 * Executa o ciclo de vida do Starter Kit em um diretório-alvo.
 *
 * @param {object} options
 * @returns {object}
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
  const distRoot = resolveDistSourceRoot(explicitSource);
  const distRes = loadDistributionManifest(distRoot);
  if (!distRes.ok) {
    return { ok: false, status: 'BLOCKED', mode, errors: [distRes.error] };
  }

  const entries = selectModuleEntries(distRes.manifest, modules);

  // Verifica integridade dos arquivos de origem antes de planejar/aplicar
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

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  let mode = 'plan';
  if (args.includes('--apply')) mode = 'apply';
  else if (args.includes('--update')) mode = 'update';
  else if (args.includes('--remove')) mode = 'remove';
  else if (args.includes('--rollback')) mode = 'rollback';

  const result = runStarterKitInit({
    target: getArgValue(args, '--target') || process.cwd(),
    mode,
    modules: getArgValue(args, '--modules'),
    gitInit: args.includes('--git-init'),
    force: args.includes('--force'),
    sourceRoot: getArgValue(args, '--source'),
    backupDir: getArgValue(args, '--backup-dir'),
    rollbackId: getArgValue(args, '--rollback'),
  });

  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  process.exitCode = result.ok ? 0 : (result.status === 'BLOCKED' ? 2 : 1);
}
