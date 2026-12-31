/**
 * @fileoverview Instalador, atualizador e removedor controlado do Starter Kit (`init.mjs`).
 *
 * Responsabilidade:
 * - `--plan` (padrão): modo estritamente somente leitura que exibe ações planejadas e colisões.
 * - `--apply`: aplica manifesto, merge não destrutivo de `.agents/hooks.json`, `.gitignore`
 *   e scripts opcionais em `package.json` (apenas se já existir), com rollback em falha parcial.
 * - `--remove`: remove apenas entradas gerenciadas, preservando históricos na central e configs alheias.
 */

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {
  CORE_VERSION,
  deriveWorkspaceIdentity,
  MANIFEST_FILENAME,
  safeRealpath,
} from '../../tools/execution-history/index.mjs';

const HOOK_KEY = 'execution-history-bootstrap';
const HOOK_ENTRY = {
  PreInvocation: [
    {
      type: 'command',
      command: 'node ../scripts/history/on-pre-invocation.mjs',
      timeout: 15,
    },
  ],
  Stop: [
    {
      type: 'command',
      command: 'node ../scripts/history/on-stop.mjs',
      timeout: 15,
    },
  ],
};

const MANAGED_SCRIPTS = {
  'history:doctor': 'node scripts/history/cli.mjs --doctor',
  'history:list': 'node scripts/history/cli.mjs --list',
  'history:inspect': 'node scripts/history/cli.mjs --inspect',
  'history:status': 'node scripts/history/cli.mjs --status',
  'history:export': 'node scripts/history/cli.mjs --export',
  'history:verify': 'node scripts/history/cli.mjs --verify',
  'history:reconcile': 'node scripts/history/cli.mjs --reconcile',
  'history:recover': 'node scripts/history/cli.mjs --recover',
};

function getArgValue(args, flag) {
  const idx = args.indexOf(flag);
  if (idx === -1) return null;
  if (args[idx + 1] && !args[idx + 1].startsWith('--')) return args[idx + 1];
  return null;
}

function checkGitTrackedMirror(targetRoot, mirrorRel) {
  const gitCheck = spawnSync('git', ['ls-files', mirrorRel], {
    cwd: targetRoot,
    encoding: 'utf8',
  });
  if (gitCheck.status === 0 && gitCheck.stdout.trim().length > 0) {
    return gitCheck.stdout.trim().split(/\r?\n/);
  }
  return [];
}

function planSetup({ targetRoot, noMirror, timezone }) {
  const realCheck = safeRealpath(targetRoot);
  if (!realCheck.real) {
    return {
      ok: false,
      blocked: true,
      reason: `WORKSPACE_UNREACHABLE:${realCheck.status}`,
      targetRoot,
      actions: [],
      warnings: [],
    };
  }

  const root = realCheck.real;
  const derived = deriveWorkspaceIdentity(root);
  const manifestPath = path.join(root, MANIFEST_FILENAME);
  const hooksPath = path.join(root, '.agents', 'hooks.json');
  const gitignorePath = path.join(root, '.gitignore');
  const pkgPath = path.join(root, 'package.json');
  const mirrorRel = 'records/execution-history';

  const actions = [];
  const warnings = [];
  const errors = [];

  // 1. Manifest
  if (fs.existsSync(manifestPath)) {
    try {
      const existing = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
      const needsUpdate = existing.installedCoreVersion !== CORE_VERSION;
      actions.push({
        file: MANIFEST_FILENAME,
        op: needsUpdate ? 'UPDATE_VERSION' : 'KEEP_EXISTING',
        previousVersion: existing.installedCoreVersion || null,
        targetVersion: CORE_VERSION,
      });
    } catch (err) {
      errors.push(`INVALID_EXISTING_MANIFEST:${err.message}`);
    }
  } else {
    actions.push({
      file: MANIFEST_FILENAME,
      op: 'CREATE',
      identity: derived,
      localMirror: !noMirror,
      timezone,
    });
  }

  // 2. .agents/hooks.json
  if (fs.existsSync(hooksPath)) {
    try {
      const existingHooks = JSON.parse(fs.readFileSync(hooksPath, 'utf8'));
      if (!existingHooks || typeof existingHooks !== 'object' || Array.isArray(existingHooks)) {
        errors.push('INVALID_HOOKS_JSON_STRUCTURE');
      } else {
        actions.push({
          file: '.agents/hooks.json',
          op: existingHooks[HOOK_KEY] ? 'KEEP_OR_SYNC_MANAGED_ENTRY' : 'MERGE_PRESERVING_EXISTING',
        });
      }
    } catch (err) {
      errors.push(`INVALID_HOOKS_JSON:${err.message}`);
    }
  } else {
    actions.push({ file: '.agents/hooks.json', op: 'CREATE' });
  }

  // 3. .gitignore (when mirror enabled)
  if (!noMirror) {
    const lineToIgnore = `${mirrorRel}/`;
    if (fs.existsSync(gitignorePath)) {
      const raw = fs.readFileSync(gitignorePath, 'utf8');
      const hasEntry = raw.split(/\r?\n/).some((l) => l.trim() === lineToIgnore || l.trim() === mirrorRel);
      actions.push({ file: '.gitignore', op: hasEntry ? 'UNCHANGED' : 'APPEND_IGNORE_ENTRY' });
    } else {
      actions.push({ file: '.gitignore', op: 'CREATE' });
    }
    const tracked = checkGitTrackedMirror(root, mirrorRel);
    if (tracked.length > 0) {
      warnings.push(`MIRROR_FILES_ALREADY_GIT_TRACKED:${tracked.join(',')}`);
    }
  }

  // 4. package.json (ONLY if already exists)
  if (fs.existsSync(pkgPath)) {
    try {
      const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
      const missingScripts = Object.keys(MANAGED_SCRIPTS).filter((k) => !pkg.scripts || !(k in pkg.scripts));
      actions.push({
        file: 'package.json',
        op: missingScripts.length > 0 ? 'MERGE_SCRIPTS' : 'UNCHANGED',
        scriptsToAdd: missingScripts,
      });
    } catch (err) {
      errors.push(`INVALID_PACKAGE_JSON:${err.message}`);
    }
  }

  return {
    ok: errors.length === 0,
    blocked: errors.length > 0,
    mode: 'plan',
    targetRoot: root,
    coreVersion: CORE_VERSION,
    identity: derived,
    actions,
    warnings,
    errors,
  };
}

function applySetup({ targetRoot, noMirror, timezone, simulateFault }) {
  const plan = planSetup({ targetRoot, noMirror, timezone });
  if (!plan.ok) {
    return { ...plan, mode: 'apply', applied: false, rolledBack: false };
  }

  const root = plan.targetRoot;
  const manifestPath = path.join(root, MANIFEST_FILENAME);
  const agentsDir = path.join(root, '.agents');
  const hooksPath = path.join(agentsDir, 'hooks.json');
  const gitignorePath = path.join(root, '.gitignore');
  const pkgPath = path.join(root, 'package.json');

  // Snapshots para rollback atômico em caso de falha parcial
  const trackedFiles = [manifestPath, hooksPath, gitignorePath, pkgPath];
  const snapshots = trackedFiles.map((filePath) => ({
    filePath,
    existed: fs.existsSync(filePath),
    content: fs.existsSync(filePath) ? fs.readFileSync(filePath, 'utf8') : null,
  }));
  const agentsDirExisted = fs.existsSync(agentsDir);

  const rollback = () => {
    for (const snap of snapshots) {
      if (snap.existed) {
        fs.mkdirSync(path.dirname(snap.filePath), { recursive: true });
        fs.writeFileSync(snap.filePath, snap.content, 'utf8');
      } else if (fs.existsSync(snap.filePath)) {
        fs.rmSync(snap.filePath, { force: true });
      }
    }
    if (!agentsDirExisted && fs.existsSync(agentsDir)) {
      try {
        if (fs.readdirSync(agentsDir).length === 0) {
          fs.rmdirSync(agentsDir);
        }
      } catch {
        // Ignore
      }
    }
  };

  try {
    // 1. Manifesto
    if (fs.existsSync(manifestPath)) {
      const existing = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
      const updated = {
        ...existing,
        schemaVersion: existing.schemaVersion || '1.0',
        installedCoreVersion: CORE_VERSION,
      };
      fs.writeFileSync(manifestPath, `${JSON.stringify(updated, null, 2)}\n`, 'utf8');
    } else {
      const manifestObj = {
        schemaVersion: '1.0',
        installedCoreVersion: CORE_VERSION,
        projectName: plan.identity.projectName,
        projectIdentifier: plan.identity.projectIdentifier,
        directoryKey: plan.identity.directoryKey,
        provider: 'antigravity',
        timezone,
        capabilities: {
          stopHook: true,
          localMirror: !noMirror,
          externalProfile: false,
        },
        storage: {
          mirrorRelativeDir: 'records/execution-history',
        },
      };
      fs.writeFileSync(manifestPath, `${JSON.stringify(manifestObj, null, 2)}\n`, 'utf8');
    }

    if (simulateFault === 'AFTER_MANIFEST') {
      throw new Error('INJECTED_FAULT:AFTER_MANIFEST');
    }

    // 2. .agents/hooks.json
    fs.mkdirSync(agentsDir, { recursive: true });
    const hooksObj = fs.existsSync(hooksPath)
      ? JSON.parse(fs.readFileSync(hooksPath, 'utf8'))
      : {};
    hooksObj[HOOK_KEY] = HOOK_ENTRY;
    fs.writeFileSync(hooksPath, `${JSON.stringify(hooksObj, null, 2)}\n`, 'utf8');

    // 3. .gitignore
    if (!noMirror) {
      const ignoreEntry = 'records/execution-history/';
      if (fs.existsSync(gitignorePath)) {
        const raw = fs.readFileSync(gitignorePath, 'utf8');
        const hasEntry = raw.split(/\r?\n/).some((l) => l.trim() === ignoreEntry || l.trim() === 'records/execution-history');
        if (!hasEntry) {
          const sep = raw.length > 0 && !raw.endsWith('\n') ? '\n' : '';
          fs.writeFileSync(gitignorePath, `${raw}${sep}${ignoreEntry}\n`, 'utf8');
        }
      } else {
        fs.writeFileSync(gitignorePath, `${ignoreEntry}\n`, 'utf8');
      }
    }

    // 4. package.json (somente se já existir)
    if (fs.existsSync(pkgPath)) {
      const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
      pkg.scripts = pkg.scripts || {};
      for (const [k, v] of Object.entries(MANAGED_SCRIPTS)) {
        if (!(k in pkg.scripts)) {
          pkg.scripts[k] = v;
        }
      }
      fs.writeFileSync(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`, 'utf8');
    }

    return {
      ...plan,
      mode: 'apply',
      applied: true,
      rolledBack: false,
    };
  } catch (err) {
    rollback();
    return {
      ok: false,
      blocked: true,
      mode: 'apply',
      applied: false,
      rolledBack: true,
      targetRoot: root,
      errors: [err.message],
    };
  }
}

function removeSetup({ targetRoot }) {
  const realCheck = safeRealpath(targetRoot);
  if (!realCheck.real) {
    return { ok: false, blocked: true, mode: 'remove', reason: `WORKSPACE_UNREACHABLE:${realCheck.status}` };
  }
  const root = realCheck.real;
  const manifestPath = path.join(root, MANIFEST_FILENAME);
  const hooksPath = path.join(root, '.agents', 'hooks.json');
  const pkgPath = path.join(root, 'package.json');
  const removed = [];

  if (fs.existsSync(manifestPath)) {
    fs.rmSync(manifestPath, { force: true });
    removed.push(MANIFEST_FILENAME);
  }

  if (fs.existsSync(hooksPath)) {
    try {
      const hooks = JSON.parse(fs.readFileSync(hooksPath, 'utf8'));
      if (hooks && typeof hooks === 'object' && HOOK_KEY in hooks) {
        delete hooks[HOOK_KEY];
        if (Object.keys(hooks).length === 0) {
          fs.rmSync(hooksPath, { force: true });
          removed.push('.agents/hooks.json (empty)');
        } else {
          fs.writeFileSync(hooksPath, `${JSON.stringify(hooks, null, 2)}\n`, 'utf8');
          removed.push(`.agents/hooks.json#${HOOK_KEY}`);
        }
      }
    } catch (err) {
      return { ok: false, blocked: true, mode: 'remove', errors: [`INVALID_HOOKS_JSON:${err.message}`] };
    }
  }

  if (fs.existsSync(pkgPath)) {
    try {
      const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
      if (pkg.scripts) {
        let changed = false;
        for (const k of Object.keys(MANAGED_SCRIPTS)) {
          if (pkg.scripts[k] === MANAGED_SCRIPTS[k]) {
            delete pkg.scripts[k];
            changed = true;
          }
        }
        if (changed) {
          fs.writeFileSync(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`, 'utf8');
          removed.push('package.json#scripts');
        }
      }
    } catch (err) {
      return { ok: false, blocked: true, mode: 'remove', errors: [`INVALID_PACKAGE_JSON:${err.message}`] };
    }
  }

  return {
    ok: true,
    mode: 'remove',
    targetRoot: root,
    removed,
    preservedCentralHistories: true,
  };
}

function main() {
  const args = process.argv.slice(2);
  const targetRoot = getArgValue(args, '--target') || process.cwd();
  const noMirror = args.includes('--no-mirror');
  const timezone = getArgValue(args, '--timezone') || 'America/Sao_Paulo';
  const simulateFault = getArgValue(args, '--simulate-fault') || process.env.EH_INIT_SIMULATE_FAULT || null;

  let result;
  if (args.includes('--remove')) {
    result = removeSetup({ targetRoot });
  } else if (args.includes('--apply')) {
    result = applySetup({ targetRoot, noMirror, timezone, simulateFault });
  } else {
    result = planSetup({ targetRoot, noMirror, timezone });
  }

  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  process.exitCode = result.ok ? 0 : 1;
}

main();
