/**
 * @fileoverview Orquestrador principal de laboratórios configuráveis (`tools/labs/manager.mjs`).
 */

import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { validateSafeId } from '../platform/index.mjs';
import { createSbxBackend, diagnoseSandboxHost, resolveSbxExecutable } from '../sandbox/index.mjs';
import { getAgentAdapter } from './agent-adapters.mjs';
import { executeCommandLocals, planCommandLocals } from './command-locals.mjs';
import { buildEffectiveManifest, loadPrivateParamsFile, persistMinimalLabState, readMinimalLabStates, resolveLabPaths } from './config-resolver.mjs';
import { prepareLabContextPack } from './context-pack.mjs';
import { executeGitProvisioning, planGitProvisioning } from './git-provisioner.mjs';
import { captureMinimalLcp, verifyLcpRestoration } from './lcp-minimal.mjs';
import { collectLabObservability } from './observability.mjs';
import { resolveLabProfiles } from './profile-resolver.mjs';
import { executeRuntimeBootstrap, planRuntimeBootstrap } from './runtime-bootstrap.mjs';
import { inspectSandboxContext } from './sandbox-inspector.mjs';
import { listLabTemplates, loadLabTemplate, validateEffectiveManifest, validatePrivateParams } from './template-validator.mjs';
import { executeDirectTransfer, prepareSelectiveTransfer } from './transfer.mjs';

function computeConfigHash(effective) {
  return crypto.createHash('sha256').update(JSON.stringify(effective || {}), 'utf8').digest('hex').slice(0, 16);
}

/**
 * Avalia os 6 critérios obrigatórios de reutilização segura (`reuseExisting: true`).
 * Qualquer divergência bloqueia recriação automática e gera diagnóstico.
 */
export function evaluateSafeReuse({ existingState, expected }) {
  if (!existingState) {
    return { ok: true, action: 'CREATE', mismatches: [] };
  }
  const mismatches = [];
  if (existingState.labId !== expected.labId) {
    mismatches.push(`LAB_ID_MISMATCH:${existingState.labId}!=${expected.labId}`);
  }
  if (existingState.templateId !== expected.templateId || (existingState.templateVersion && existingState.templateVersion !== expected.templateVersion)) {
    mismatches.push(`TEMPLATE_MISMATCH:${existingState.templateId}@${existingState.templateVersion}!=${expected.templateId}@${expected.templateVersion}`);
  }
  if (existingState.projectId && expected.projectId && existingState.projectId !== expected.projectId) {
    mismatches.push(`PROJECT_MISMATCH:${existingState.projectId}!=${expected.projectId}`);
  }
  if (existingState.configHash && expected.configHash && existingState.configHash !== expected.configHash) {
    mismatches.push(`CONFIG_HASH_MISMATCH:${existingState.configHash}!=${expected.configHash}`);
  }
  if (existingState.provisioned !== true) {
    mismatches.push('PROVISIONING_STATE_INCOMPLETE');
  }
  if (existingState.hasUnpreservedChanges === true) {
    mismatches.push('UNPRESERVED_CHANGES_PRESENT');
  }

  return {
    ok: mismatches.length === 0,
    action: mismatches.length === 0 ? 'REUSE' : 'BLOCKED',
    mismatches,
  };
}

function resolveBackend(options = {}) {
  if (options.backend) return options.backend;
  const resolved = resolveSbxExecutable({ sbxBin: options.sbxBin });
  return createSbxBackend({ sbxBin: resolved.executablePath || options.sbxBin || 'sbx' });
}

function resolveTemplatePath(target, templateRef) {
  if (!templateRef) return null;
  if (templateRef.endsWith('.json')) return path.resolve(target, templateRef);
  const root = path.resolve(target);
  const canonical = path.join(root, 'tools', 'labs', 'templates', templateRef, `${templateRef}.lab.json`);
  if (fs.existsSync(canonical)) return canonical;
  const legacy = path.join(root, 'templates', 'labs', 'definitions', `${templateRef}.lab.json`);
  if (fs.existsSync(legacy)) return legacy;
  return canonical;
}

function safeCheckId(raw) {
  try {
    return { valid: true, id: validateSafeId(raw) };
  } catch (err) {
    return { valid: false, error: err.message };
  }
}

/**
 * Gera plano determinístico de criação do laboratório sem efeitos colaterais no backend.
 */
export function planLab({
  target,
  template,
  name,
  privateParams = {},
  paramsFile = null,
  cliFlags = {},
  env = process.env,
  privateConfig = null,
}) {
  let loadedParamsSpec = null;
  let mergedPrivateParams = { ...privateParams };
  let resourceOverrides = null;
  let effectiveName = name;
  let effectiveTemplate = template;
  let privateProfileDir = null;
  const mergedCliFlags = { ...cliFlags };

  if (paramsFile) {
    const pf = loadPrivateParamsFile(paramsFile);
    if (!pf.ok) {
      return { ok: false, status: 'BLOCKED', errors: pf.errors };
    }
    loadedParamsSpec = pf.data;
    const pVal = validatePrivateParams(loadedParamsSpec);
    if (!pVal.ok) {
      return { ok: false, status: 'BLOCKED', errors: pVal.errors, warnings: pVal.warnings };
    }
    effectiveName = effectiveName || loadedParamsSpec.name;
    effectiveTemplate = effectiveTemplate || loadedParamsSpec.template;
    resourceOverrides = loadedParamsSpec.resourceOverrides || null;
    if (loadedParamsSpec.labStateRoot && !mergedCliFlags.labStateRoot) {
      mergedCliFlags.labStateRoot = loadedParamsSpec.labStateRoot;
    }
    if (loadedParamsSpec.parameters && typeof loadedParamsSpec.parameters === 'object') {
      mergedPrivateParams = { ...loadedParamsSpec.parameters, ...mergedPrivateParams };
    }
    privateProfileDir = path.dirname(pf.path);
    const defaultCtx = path.join(privateProfileDir, 'context');
    if (!mergedCliFlags.contextDir && fs.existsSync(defaultCtx)) {
      mergedCliFlags.contextDir = defaultCtx;
    }
  } else if (Object.keys(mergedPrivateParams).length > 0) {
    const pVal = validatePrivateParams(mergedPrivateParams);
    if (!pVal.ok) {
      return { ok: false, status: 'BLOCKED', errors: pVal.errors, warnings: pVal.warnings };
    }
  }

  const labIdCheck = safeCheckId(effectiveName || effectiveTemplate);
  if (!labIdCheck.valid || !labIdCheck.id) {
    return { ok: false, status: 'BLOCKED', errors: [`INVALID_LAB_NAME:${labIdCheck.error}`] };
  }
  const labId = labIdCheck.id;

  const tplPath = resolveTemplatePath(target, effectiveTemplate);
  if (!tplPath) {
    return { ok: false, status: 'BLOCKED', errors: ['TEMPLATE_REQUIRED'] };
  }

  const loaded = loadLabTemplate(tplPath);
  if (!loaded.ok) {
    return { ok: false, status: loaded.status, errors: loaded.errors, warnings: loaded.warnings };
  }

  const resolvedPaths = resolveLabPaths({ cliFlags: mergedCliFlags, env, privateConfig });
  const manifest = buildEffectiveManifest({
    publicTemplate: loaded.template,
    privateParams: mergedPrivateParams,
    resourceOverrides,
    resolvedPaths,
    labName: labId,
  });

  if (manifest.unresolvedPlaceholders.length > 0) {
    return {
      ok: false,
      status: 'BLOCKED',
      labId,
      errors: manifest.unresolvedPlaceholders.map((p) => `UNRESOLVED_PLACEHOLDER:${p}`),
      manifestInMemory: true,
    };
  }

  const effValidation = validateEffectiveManifest(manifest.effective);
  if (!effValidation.ok) {
    return {
      ok: false,
      status: 'BLOCKED',
      labId,
      errors: effValidation.errors,
      warnings: effValidation.warnings,
      manifestInMemory: true,
    };
  }

  const agentAdapter = getAgentAdapter(manifest.effective.agent.type);
  const gitPlan = planGitProvisioning({
    repositories: manifest.effective.repositories,
    merges: manifest.effective.merges || [],
  });
  const repoDirMap = new Map(
    (gitPlan.steps || []).filter((s) => s.type === 'clone').map((s) => [s.repoId, s.destDir]),
  );

  const hasProfiles =
    Boolean(manifest.effective.configuration?.profiles?.length) ||
    Boolean(manifest.effective.commandLocals?.profiles?.length) ||
    Boolean(manifest.effective.validationProfile);
  const profileRes = hasProfiles
    ? resolveLabProfiles({
        target,
        privateProfileDir,
        configurationProfiles: manifest.effective.configuration?.profiles || [],
        commandLocalProfiles: manifest.effective.commandLocals?.profiles || [],
        validationProfile: manifest.effective.validationProfile || null,
      })
    : { ok: true, errors: [], warnings: [], configurations: [], commands: [], validationCommands: [], profileIds: null };

  const commandLocalsPlan = manifest.effective.commandLocals?.enabled
    ? planCommandLocals({
        commands: profileRes.commands,
        repoDirMap,
        validateAfterInstall: manifest.effective.commandLocals.validateAfterInstall !== false,
      })
    : { ok: true, errors: [], items: [], sandboxBinDir: null, validateAfterInstall: false };

  const primaryRepo = manifest.effective.repositories.find((r) => r.role === 'primary') || manifest.effective.repositories[0];
  const lcpCapture =
    manifest.effective.restoration?.mode === 'context-package' && primaryRepo?.source && fs.existsSync(primaryRepo.source)
      ? captureMinimalLcp({
          repoDir: primaryRepo.source,
          labId,
          allowlist: manifest.effective.transferPolicy?.allowlist || [],
          includeLocalCommits: manifest.effective.restoration.includeLocalCommits !== false,
          includeWorkingTree: manifest.effective.restoration.includeWorkingTree !== false,
        })
      : { ok: true, status: 'NOT_APPLICABLE', manifest: null, errors: [] };

  const contextPack = prepareLabContextPack({
    contextSpec: manifest.effective.contextFiles || {},
    sourceDir: resolvedPaths.contextDir,
    openableProjects: manifest.effective.openableProjects || [],
  });

  const transferAllowlist = (manifest.effective.transferPolicy?.allowlist || []).map((rel) => ({
    sourceRel: rel,
    destRel: rel,
  }));
  const transferPlan =
    manifest.effective.transferPolicy?.mode === 'selective-allowlist' && transferAllowlist.length > 0 && resolvedPaths.configDir
      ? prepareSelectiveTransfer({ allowlist: transferAllowlist, sourceRoot: resolvedPaths.configDir })
      : { ok: true, status: 'PASS', items: [], blocked: [], errors: [] };

  const runtimePlan = manifest.effective.runtime?.enabled
    ? planRuntimeBootstrap({
        repoDir: primaryRepo?.source && fs.existsSync(primaryRepo.source) ? primaryRepo.source : null,
        runtimeSpec: manifest.effective.runtime,
        autoDetect: Boolean(manifest.effective.runtime.autoDetect),
      })
    : { ok: true, status: 'NOT_APPLICABLE', steps: [], detectedRuntimes: [], dockerfileTemplate: null, proxySafe: true, noDebianApt: true, errors: [] };

  const combinedErrors = [
    ...profileRes.errors,
    ...commandLocalsPlan.errors,
    ...(lcpCapture.errors || []),
    ...contextPack.errors,
    ...transferPlan.errors,
    ...(runtimePlan.errors || []),
  ];
  const allOk = profileRes.ok && commandLocalsPlan.ok && lcpCapture.ok && contextPack.ok && transferPlan.ok && runtimePlan.ok;

  const effectiveValidationCommands =
    profileRes.validationCommands.length > 0
      ? profileRes.validationCommands
      : manifest.effective.validationCommands || [];

  return {
    ok: allOk,
    status: allOk ? 'PASS' : 'BLOCKED',
    dryRun: true,
    labId,
    templateId: loaded.template.id,
    templateVersion: loaded.template.schemaVersion,
    configHash: computeConfigHash(manifest.effective),
    backendType: manifest.effective.backend.type,
    agent: agentAdapter.buildLabConfig({
      labId,
      openableProjects: manifest.effective.openableProjects || [],
    }),
    resources: manifest.effective.resources || null,
    networkPolicy: manifest.effective.networkPolicy || null,
    gitPlan,
    profilesSummary: profileRes.profileIds,
    commandLocalsSummary: {
      enabled: Boolean(manifest.effective.commandLocals?.enabled),
      commandsCount: commandLocalsPlan.items.length,
      commands: commandLocalsPlan.items.map((i) => ({ name: i.name, targetPath: i.targetPath, destPath: i.destPath })),
    },
    lcpSummary: lcpCapture.manifest,
    contextSummary: {
      ok: contextPack.ok,
      filesCount: contextPack.items.length,
      pointersCount: contextPack.projectPointers.length,
      warnings: contextPack.warnings,
      errors: contextPack.errors,
    },
    transferSummary: {
      ok: transferPlan.ok,
      itemsCount: transferPlan.items.length,
      blockedCount: transferPlan.blocked.length,
      errors: transferPlan.errors,
    },
    runtimeBootstrapSummary: {
      enabled: Boolean(manifest.effective.runtime?.enabled),
      proxySafe: runtimePlan.proxySafe !== false,
      noDebianApt: runtimePlan.noDebianApt !== false,
      stepsCount: (runtimePlan.steps || []).length,
      detectedRuntimes: runtimePlan.detectedRuntimes || [],
      dockerfileTemplate: runtimePlan.dockerfileTemplate || null,
    },
    openableProjects: manifest.effective.openableProjects || [],
    validationCommands: effectiveValidationCommands,
    errors: combinedErrors,
    // Dados completos em memória para execução imediata por createLab (não gravar em disco)
    _inMemory: { manifest, contextPack, transferPlan, commandLocalsPlan, lcpCapture, repoDirMap, runtimePlan },
  };
}

/**
 * Cria e provisiona o laboratório usando o backend configurado (real ou simulado).
 */
export function createLab(options) {
  const plan = planLab(options);
  if (!plan.ok) return plan;

  const backend = resolveBackend(options);
  const { manifest, contextPack, transferPlan, commandLocalsPlan, lcpCapture, repoDirMap, runtimePlan } = plan._inMemory;
  const eff = manifest.effective;
  const agentAdapter = getAgentAdapter(eff.agent.type);
  const stateDir = manifest.resolvedPaths.stateDir;
  const primaryProjectId = eff.openableProjects?.[0] || eff.repositories?.[0]?.id || null;

  if (eff.persistencePolicy?.reuseExisting === true && stateDir) {
    const existingState = readMinimalLabStates(stateDir).find((s) => s.labId === plan.labId) || null;
    if (existingState) {
      const reuseCheck = evaluateSafeReuse({
        existingState,
        expected: {
          labId: plan.labId,
          templateId: plan.templateId,
          templateVersion: plan.templateVersion,
          projectId: primaryProjectId,
          configHash: plan.configHash,
        },
      });
      if (!reuseCheck.ok) {
        return {
          ok: false,
          status: 'BLOCKED',
          labId: plan.labId,
          errors: ['UNSAFE_REUSE_DIVERGENCE', ...reuseCheck.mismatches],
          reuseDiagnostics: reuseCheck,
        };
      }
      return {
        ok: true,
        status: 'PASS',
        reused: true,
        labId: plan.labId,
        templateId: plan.templateId,
        transferCount: 0,
        gitOperationsCount: 0,
        commandLocalsInstalled: 0,
        agentInitSpec: agentAdapter.buildInitSpec({}),
      };
    }
  }

  const diag = backend.diagnose ? backend.diagnose() : { ok: true };
  if (!diag.ok) {
    return { ok: false, status: 'BLOCKED', labId: plan.labId, errors: [`BACKEND_NOT_READY:${diag.operationalState || 'BLOCKED'}`] };
  }

  const allowHostRepoMount = eff.isolationPolicy?.allowHostRepoMount === true;
  const readOnlyWorkspaces = allowHostRepoMount
    ? (eff.repositories || [])
      .map((r) => String(r.source || '').trim())
      .filter((src) => path.isAbsolute(src) && fs.existsSync(src))
    : [];

  let workspaceAnchor = null;
  if (readOnlyWorkspaces.length > 0) {
    workspaceAnchor = path.join(manifest.resolvedPaths.labStateRoot || stateDir || os.tmpdir(), plan.labId, 'workspace-anchor');
    fs.mkdirSync(workspaceAnchor, { recursive: true, mode: 0o700 });
  }

  const createRes = backend.create({
    name: plan.labId,
    agent: eff.agent.type,
    workspace: workspaceAnchor,
    readOnlyWorkspaces,
    cpus: eff.resources?.cpus,
    memory: eff.resources?.memory,
    clone: Boolean(eff.backend.cloneMode),
    template: eff.backend.template,
  });
  if (!createRes.ok) {
    return { ok: false, status: 'FAIL', labId: plan.labId, errors: [`SANDBOX_CREATE_FAILED:${createRes.stderr || createRes.error || createRes.exitCode}`] };
  }

  if (typeof backend.exec === 'function') {
    const wsBoot = backend.exec(plan.labId, [
      'sh',
      '-c',
      'if [ ! -d /workspace ]; then (mkdir -p /workspace 2>/dev/null || (sudo -n mkdir -p /workspace && sudo -n chown "$(id -u):$(id -g)" /workspace)); fi && mkdir -p /workspace/repos && git config --global --add safe.directory "*" && line="export PATH=\\"\\$HOME/.local/bin:/workspace/.sandbox-bin:\\$PATH\\"" && for rc in "$HOME/.profile" "$HOME/.bashrc"; do [ -f "$rc" ] || touch "$rc"; grep -Fq ".local/bin:/workspace/.sandbox-bin" "$rc" || printf "\\n%s\\n" "$line" >> "$rc"; done',
    ]);
    if (!wsBoot.ok) {
      return {
        ok: false,
        status: 'FAIL',
        labId: plan.labId,
        errors: [`SANDBOX_WORKSPACE_BOOTSTRAP_FAILED:${wsBoot.stderr || wsBoot.error || wsBoot.exitCode}`],
      };
    }
  }

  const transferExec = executeDirectTransfer(backend, plan.labId, [
    ...transferPlan.items,
    ...contextPack.items.map((i) => ({ destPath: i.destPath, content: i.content, bytes: Buffer.byteLength(i.content), sha256: 'context', redactedCount: 0 })),
  ]);
  if (!transferExec.ok) {
    return { ok: false, status: 'FAIL', labId: plan.labId, errors: ['TRANSFER_FAILED'], detail: transferExec.errors };
  }

  let effectiveGitPlan = plan.gitPlan;
  if (!allowHostRepoMount && typeof backend.copyFileToSandbox === 'function') {
    const localRepos = (eff.repositories || []).filter((r) => {
      const src = String(r.source || '').trim();
      return path.isAbsolute(src) && fs.existsSync(path.join(src, '.git'));
    });
    if (localRepos.length > 0) {
      const tmpBundleDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ie-lab-bundle-'));
      try {
        const mappedRepos = (eff.repositories || []).map((r) => {
          const src = String(r.source || '').trim();
          if (!path.isAbsolute(src) || !fs.existsSync(path.join(src, '.git'))) return r;
          const hostBundle = path.join(tmpBundleDir, `${r.id}.bundle`);
          const bRes = spawnSync('git', ['-C', src, 'bundle', 'create', hostBundle, '--all'], { encoding: 'utf8' });
          if (bRes.status !== 0) {
            throw new Error(`GIT_BUNDLE_CREATE_FAILED:${r.id}:${bRes.stderr || bRes.status}`);
          }
          const sandboxBundle = `/tmp/lab-repo-${r.id}.bundle`;
          const cpRes = backend.copyFileToSandbox(plan.labId, { srcPath: hostBundle, destPath: sandboxBundle });
          if (!cpRes.ok) {
            throw new Error(`GIT_BUNDLE_COPY_FAILED:${r.id}:${cpRes.stderr || cpRes.error || cpRes.exitCode}`);
          }
          return { ...r, bundlePath: sandboxBundle };
        });
        effectiveGitPlan = planGitProvisioning({ repositories: mappedRepos, merges: eff.merges || [] });
      } finally {
        fs.rmSync(tmpBundleDir, { recursive: true, force: true });
      }
    }
  }

  const gitExec = executeGitProvisioning(backend, plan.labId, effectiveGitPlan);
  if (!gitExec.ok) {
    return { ok: false, status: 'FAIL', labId: plan.labId, errors: [gitExec.error], gitExec };
  }

  // Ponteiros não invasivos para projetos consumidores
  for (const ptr of contextPack.projectPointers) {
    backend.transferContent(plan.labId, { destPath: ptr.pointerFile, content: ptr.pointerContent });
    const repoDir = path.posix.dirname(ptr.pointerFile);
    const quotedRepoDir = `'${String(repoDir).replace(/'/g, `'\\''`)}'`;
    const pointerName = path.posix.basename(ptr.pointerFile);
    const excludeScript = [
      `repo_dir=${quotedRepoDir}`,
      'if git -C "$repo_dir" rev-parse --is-inside-work-tree >/dev/null 2>&1; then',
      '  exc=$(git -C "$repo_dir" rev-parse --git-path info/exclude 2>/dev/null || true)',
      '  if [ -n "$exc" ]; then',
      '    case "$exc" in /*) ;; *) exc="$repo_dir/$exc" ;; esac',
      '    mkdir -p "$(dirname "$exc")"',
      `    grep -qxF '${pointerName}' "$exc" 2>/dev/null || printf '\\n${pointerName}\\n' >> "$exc"`,
      '  fi',
      'fi',
    ].join('; ');
    backend.exec(plan.labId, ['sh', '-lc', excludeScript]);
  }

  let lcpValidation = null;
  if (eff.restoration?.mode === 'context-package' && eff.restoration.verifyIntegrity !== false && lcpCapture?.manifest) {
    const primaryDest = repoDirMap.get(primaryProjectId) || '/workspace/repos/primary-core';
    lcpValidation = verifyLcpRestoration(backend, plan.labId, primaryDest, lcpCapture.manifest);
  }

  let commandLocalsExec = { ok: true, installedCount: 0, validatedCount: 0, errors: [] };
  if (eff.commandLocals?.enabled) {
    commandLocalsExec = executeCommandLocals(backend, plan.labId, commandLocalsPlan);
    if (!commandLocalsExec.ok) {
      return { ok: false, status: 'FAIL', labId: plan.labId, errors: commandLocalsExec.errors };
    }
  }

  let runtimeBootstrapExec = { ok: true, status: 'NOT_APPLICABLE', installed: [], alreadyPresent: [], failed: [] };
  if (eff.runtime?.enabled && runtimePlan?.steps?.length > 0) {
    runtimeBootstrapExec = executeRuntimeBootstrap(backend, plan.labId, runtimePlan, { dryRun: false });
    if (!runtimeBootstrapExec.ok) {
      return {
        ok: false,
        status: 'FAIL',
        labId: plan.labId,
        errors: ['RUNTIME_BOOTSTRAP_FAILED', ...runtimeBootstrapExec.failed.map((f) => `${f.tool}:${f.exitCode}`)],
        runtimeBootstrapExec,
      };
    }
  }

  if (stateDir) {
    persistMinimalLabState(stateDir, plan.labId, {
      templateId: plan.templateId,
      templateVersion: plan.templateVersion,
      projectId: primaryProjectId,
      configHash: plan.configHash,
      backend: eff.backend.type,
      agent: agentAdapter.name,
      status: 'CREATED',
      provisioned: true,
      hasUnpreservedChanges: false,
      resultExported: false,
    });
  }

  return {
    ok: true,
    status: 'PASS',
    reused: false,
    labId: plan.labId,
    templateId: plan.templateId,
    transferCount: transferExec.transferredCount,
    gitOperationsCount: gitExec.operations.length,
    commandLocalsInstalled: commandLocalsExec.installedCount,
    runtimeBootstrap: runtimeBootstrapExec,
    lcpValidation,
    agentInitSpec: agentAdapter.buildInitSpec({}),
  };
}

export function listLabs({ backend, cliFlags = {}, env = process.env } = {}) {
  const b = resolveBackend({ backend });
  const paths = resolveLabPaths({ cliFlags, env });
  const sbRes = b.list();
  const states = readMinimalLabStates(paths.stateDir);
  return {
    ok: sbRes.ok,
    status: sbRes.ok ? 'PASS' : 'FAIL',
    sandboxes: sbRes.sandboxes || [],
    provisionerStates: states,
    errors: sbRes.ok ? [] : [sbRes.stderr || sbRes.error || 'LIST_FAILED'],
  };
}

/**
 * Inspeciona um laboratório SBX de forma unilateral e somente leitura (Host -> SBX),
 * capturando opcionalmente estado Git, saúde de runtimes e última sessão do agente.
 *
 * @param {object} [options] Opções de inspeção.
 * @returns {object} Resultado da inspeção.
 */
export function inspectLab({
  name,
  backend,
  cliFlags = {},
  env = process.env,
  includeContext = true,
  writeReport = false,
  reportDir = null,
} = {}) {
  const id = safeCheckId(name);
  if (!id.valid) return { ok: false, status: 'BLOCKED', errors: [`INVALID_LAB_NAME:${id.error}`] };
  const b = resolveBackend({ backend });
  const paths = resolveLabPaths({ cliFlags, env });
  const res = b.inspect(id.id);
  const state = readMinimalLabStates(paths.stateDir).find((s) => s.labId === id.id) || null;
  const reportRoot = reportDir || (paths.labStateRoot ? path.join(paths.labStateRoot, id.id, 'reports') : null);
  const sandboxContext = res.ok && includeContext && typeof b.exec === 'function'
    ? inspectSandboxContext({ labId: id.id, backend: b, reportRoot, writeReport })
    : null;

  return {
    ok: res.ok,
    status: res.ok ? 'PASS' : 'FAIL',
    labId: id.id,
    detail: res.detail,
    provisionerState: state,
    sandboxContext,
    errors: res.ok ? [] : [res.stderr || res.error || 'INSPECT_FAILED'],
  };
}

export function startLab({ name, backend }) {
  const id = safeCheckId(name);
  if (!id.valid) return { ok: false, status: 'BLOCKED', errors: [`INVALID_LAB_NAME:${id.error}`] };
  const res = resolveBackend({ backend }).start(id.id);
  return { ok: res.ok, status: res.ok ? 'PASS' : 'FAIL', labId: id.id, errors: res.ok ? [] : [res.stderr || 'START_FAILED'] };
}

export function stopLab({ name, backend }) {
  const id = safeCheckId(name);
  if (!id.valid) return { ok: false, status: 'BLOCKED', errors: [`INVALID_LAB_NAME:${id.error}`] };
  const res = resolveBackend({ backend }).stop(id.id);
  return { ok: res.ok, status: res.ok ? 'PASS' : 'FAIL', labId: id.id, errors: res.ok ? [] : [res.stderr || 'STOP_FAILED'] };
}

export function execInLab({ name, argv, workdir, backend }) {
  const id = safeCheckId(name);
  if (!id.valid) return { ok: false, status: 'BLOCKED', errors: [`INVALID_LAB_NAME:${id.error}`] };
  const res = resolveBackend({ backend }).exec(id.id, argv, { workdir });
  return {
    ok: res.ok,
    status: res.ok ? 'PASS' : 'FAIL',
    labId: id.id,
    exitCode: res.exitCode,
    stdout: res.stdout,
    stderr: res.stderr,
    errors: res.ok ? [] : [res.stderr || `EXIT_${res.exitCode}`],
  };
}

/**
 * Monta o comando/fluxo de abertura do agente em um projeto do laboratório (sem instalar launcher).
 */
export function openLab({ name, project = null, agent = 'antigravity', backend, dryRun = true }) {
  const id = safeCheckId(name);
  if (!id.valid) return { ok: false, status: 'BLOCKED', errors: [`INVALID_LAB_NAME:${id.error}`] };
  const adapter = getAgentAdapter(agent);
  const cmdArgv = adapter.buildOpenInProjectCmd({
    projectSubdir: project || '',
    sandboxWorkspace: '/workspace/repos',
    contextAddDir: '/workspace/.lab-context',
  });
  const hostCommand = ['sbx', 'exec', '-it', id.id, ...cmdArgv];

  if (dryRun) {
    return {
      ok: true,
      status: 'PASS',
      dryRun: true,
      labId: id.id,
      project,
      agent: adapter.name,
      hostCommand,
      launcherInstalled: false,
    };
  }

  const res = resolveBackend({ backend }).exec(id.id, cmdArgv, { interactive: true });
  return {
    ok: res.ok,
    status: res.ok ? 'PASS' : 'FAIL',
    labId: id.id,
    project,
    agent: adapter.name,
    hostCommand,
    exitCode: res.exitCode,
  };
}

export function getLabLogs({ name = null, tail = 100, backend, cliFlags = {}, env = process.env } = {}) {
  const b = resolveBackend({ backend });
  const paths = resolveLabPaths({ cliFlags, env });
  const obs = collectLabObservability({ backend: b, stateDir: paths.stateDir, labId: name, tail });
  return { ok: true, status: 'PASS', ...obs };
}

export function getLabProcesses({ name, backend }) {
  const id = safeCheckId(name);
  if (!id.valid) return { ok: false, status: 'BLOCKED', errors: [`INVALID_LAB_NAME:${id.error}`] };
  const res = resolveBackend({ backend }).processes(id.id);
  return { ok: res.ok, status: res.ok ? 'PASS' : 'FAIL', labId: id.id, processesText: res.processesText || '', errors: res.ok ? [] : ['PROCESSES_UNAVAILABLE'] };
}

export function getLabContainers({ name, backend }) {
  const id = safeCheckId(name);
  if (!id.valid) return { ok: false, status: 'BLOCKED', errors: [`INVALID_LAB_NAME:${id.error}`] };
  const res = resolveBackend({ backend }).containers(id.id);
  return { ok: res.ok, status: res.ok ? 'PASS' : 'FAIL', labId: id.id, containers: res.containers || [], errors: res.ok ? [] : ['CONTAINERS_UNAVAILABLE'] };
}

export function verifyLab({ name, target, template, validationProfile = null, backend }) {
  const id = safeCheckId(name);
  if (!id.valid) return { ok: false, status: 'BLOCKED', errors: [`INVALID_LAB_NAME:${id.error}`] };
  const b = resolveBackend({ backend });
  const inspectRes = b.inspect(id.id);
  if (!inspectRes.ok) {
    return { ok: false, status: 'FAIL', labId: id.id, errors: ['SANDBOX_NOT_FOUND'] };
  }
  const tplPath = resolveTemplatePath(target, template);
  const validationResults = [];
  let commandsToRun = [];
  if (tplPath) {
    const loaded = loadLabTemplate(tplPath);
    if (loaded.ok) {
      if (Array.isArray(loaded.template.validationCommands)) {
        commandsToRun = loaded.template.validationCommands;
      } else {
        const effProfile =
          validationProfile ||
          (typeof loaded.template.validationProfile === 'string' && !loaded.template.validationProfile.startsWith('${')
            ? loaded.template.validationProfile
            : null);
        if (effProfile && target) {
          const pRes = resolveLabProfiles({ target, validationProfile: effProfile });
          if (pRes.ok) commandsToRun = pRes.validationCommands;
        }
      }
    }
  } else if (validationProfile && target) {
    const pRes = resolveLabProfiles({ target, validationProfile });
    if (pRes.ok) commandsToRun = pRes.validationCommands;
  }

  for (const vc of commandsToRun) {
    const execRes = b.exec(id.id, vc.argv, { workdir: vc.workdir ? path.posix.join('/workspace/repos', vc.workdir) : '/workspace/repos' });
    validationResults.push({ id: vc.id, ok: execRes.ok, exitCode: execRes.exitCode });
  }

  const allOk = validationResults.every((r) => r.ok);
  return {
    ok: allOk,
    status: allOk ? 'PASS' : 'FAIL',
    labId: id.id,
    validationResults,
  };
}

export function removeLab({ name, target = null, template = null, force = false, cliFlags = {}, env = process.env, backend }) {
  const id = safeCheckId(name);
  if (!id.valid) return { ok: false, status: 'BLOCKED', errors: [`INVALID_LAB_NAME:${id.error}`] };

  if (!force) {
    const paths = resolveLabPaths({ cliFlags, env });
    const existingState = readMinimalLabStates(paths.stateDir).find((s) => s.labId === id.id) || null;
    const tplPath = target && (template || existingState?.templateId) ? resolveTemplatePath(target, template || existingState?.templateId) : null;
    const loadedTpl = tplPath ? loadLabTemplate(tplPath) : null;
    const requireExport = Boolean(loadedTpl?.ok && loadedTpl.template.persistencePolicy?.requireResultExportBeforeRemoval);
    if (requireExport && existingState && existingState.resultExported !== true) {
      return {
        ok: false,
        status: 'BLOCKED',
        labId: id.id,
        errors: ['RESULT_EXPORT_REQUIRED_BEFORE_REMOVAL'],
      };
    }
  }

  const res = resolveBackend({ backend }).rm(id.id);
  return { ok: res.ok, status: res.ok ? 'PASS' : 'FAIL', labId: id.id, errors: res.ok ? [] : [res.stderr || 'RM_FAILED'] };
}

export function doctorLab({ target, sbxBin, env = process.env } = {}) {
  const sbxDiag = diagnoseSandboxHost({ sbxBin, env });
  const paths = resolveLabPaths({ env });
  const templates = target ? listLabTemplates({ target }) : { ok: true, templates: [] };
  return {
    ok: sbxDiag.ok && templates.ok,
    status: sbxDiag.ok && templates.ok ? 'PASS' : sbxDiag.status,
    sandbox: sbxDiag,
    paths,
    templatesCount: templates.templates?.length || 0,
  };
}

export { listLabTemplates };
