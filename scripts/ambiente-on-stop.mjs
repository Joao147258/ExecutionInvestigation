/**
 * @fileoverview Handler local do hook `Stop` para separar fisicamente sessões diretas (`records/execution-history/`) de sessões `ambiente` (`records/ambiente/`).
 *
 * Não é incluído no Starter Kit (`dist/starter-kit/`).
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  appendDiagnostic,
  parseNovaseCommand,
  resolveBootstrapConfig,
  runBootstrapPipeline,
  safeRealpath,
  sanitizeDiagnostic,
  validateStopHookPayload,
} from '../tools/execution-history/index.mjs';
import { checkForbiddenPaths, loadLauncherConfig, resolveLauncherProfile } from '../tools/launcher/index.mjs';

const WORKSPACE_ROOT_FROM_SCRIPT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function isSameOrInside(targetReal, baseReal) {
  const rel = path.relative(baseReal, targetReal);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

function buildAmbienteSessionConfig(baseConfig, mirrorDir, allowedAdditionalWorkspaces) {
  return resolveBootstrapConfig({
    expectedWorkspaceRoot: WORKSPACE_ROOT_FROM_SCRIPT,
    projectName: `${baseConfig.projectName} (Ambiente)`,
    projectIdentifier: `${baseConfig.projectIdentifier}-ambiente`,
    directoryKey: `${baseConfig.directoryKey}-ambiente`,
    mirrorDir,
    ...(allowedAdditionalWorkspaces ? { allowedAdditionalWorkspaces } : {}),
  });
}

function parseAllowedWorkspacesEnv(raw) {
  if (raw === undefined || raw === '') {
    return { ok: true, list: [] };
  }
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return { ok: false, list: [], error: 'INVALID_AMBIENTE_ALLOWED_WORKSPACES:not_array' };
    }
    const invalid = parsed.some((item) => typeof item !== 'string' || item.trim().length === 0);
    if (invalid) {
      return { ok: false, list: [], error: 'INVALID_AMBIENTE_ALLOWED_WORKSPACES:invalid_element' };
    }
    return { ok: true, list: parsed.map((item) => item.trim()) };
  } catch {
    return { ok: false, list: [], error: 'INVALID_AMBIENTE_ALLOWED_WORKSPACES:invalid_json' };
  }
}

function resolveSessionConfig(payload, baseConfig) {
  const defaultAmbienteMirror = path.join(WORKSPACE_ROOT_FROM_SCRIPT, 'records', 'ambiente');
  if (process.env.EH_SESSION_SCOPE === 'ambiente') {
    const parsedEnv = parseAllowedWorkspacesEnv(process.env.AMBIENTE_ALLOWED_WORKSPACES);
    if (!parsedEnv.ok) {
      appendDiagnostic(baseConfig.stateDir, {
        event: 'HOOK_STOP_INVALID_ALLOWED_WORKSPACES',
        error: parsedEnv.error,
      });
    }
    return buildAmbienteSessionConfig(baseConfig, defaultAmbienteMirror, parsedEnv.list);
  }

  const workspacePaths = Array.isArray(payload?.workspacePaths) ? payload.workspacePaths : [];
  if (workspacePaths.length <= 1) {
    return baseConfig;
  }

  const cfgRes = loadLauncherConfig();
  if (!cfgRes.ok || !cfgRes.config) {
    return baseConfig;
  }

  const expectedReal = safeRealpath(WORKSPACE_ROOT_FROM_SCRIPT).real || WORKSPACE_ROOT_FROM_SCRIPT;
  const cfgRootReal =
    safeRealpath(cfgRes.config.investigationExecuteRoot).real || cfgRes.config.investigationExecuteRoot;
  if (cfgRootReal !== expectedReal) {
    return baseConfig;
  }

  const profileDirs = [];
  if (cfgRes.config.profiles) {
    for (const pName of Object.keys(cfgRes.config.profiles)) {
      const pRes = resolveLauncherProfile(cfgRes.config, pName);
      if (pRes.ok && Array.isArray(pRes.dirs)) {
        profileDirs.push(...pRes.dirs);
      }
    }
  } else {
    const defRes = resolveLauncherProfile(cfgRes.config, null);
    if (defRes.ok && Array.isArray(defRes.dirs)) {
      profileDirs.push(...defRes.dirs);
    }
  }
  const resolvedAddDirs = [...new Set([...(cfgRes.config.addDirs || []), ...profileDirs])];
  if (resolvedAddDirs.length === 0) {
    return baseConfig;
  }

  const forbiddenCheck = checkForbiddenPaths({
    rootDir: WORKSPACE_ROOT_FROM_SCRIPT,
    candidateDirs: resolvedAddDirs,
    forbiddenPaths: cfgRes.config.forbiddenPaths || [],
  });
  if (!forbiddenCheck.ok) {
    appendDiagnostic(baseConfig.stateDir, {
      event: 'HOOK_STOP_FORBIDDEN_PATH_BLOCKED',
      errors: forbiddenCheck.errors,
    });
    return baseConfig;
  }

  const allowedReal = resolvedAddDirs.map((dir) => safeRealpath(dir).real || dir);
  const extraRealPaths = workspacePaths
    .filter((wp) => typeof wp === 'string' && wp.trim().length > 0)
    .map((wp) => safeRealpath(path.resolve(wp.trim())).real)
    .filter((real) => real && !isSameOrInside(real, expectedReal));

  if (extraRealPaths.length === 0) {
    return baseConfig;
  }

  const allExtraAuthorized = extraRealPaths.every((extra) =>
    allowedReal.some((allowed) => isSameOrInside(extra, allowed)),
  );
  if (!allExtraAuthorized) {
    return baseConfig;
  }

  return buildAmbienteSessionConfig(baseConfig, defaultAmbienteMirror, resolvedAddDirs);
}

function main() {
  const baseConfig = resolveBootstrapConfig({ expectedWorkspaceRoot: WORKSPACE_ROOT_FROM_SCRIPT });
  let activeConfig = baseConfig;
  try {
    const raw = fs.readFileSync(0, 'utf8');
    const payload = JSON.parse(raw);
    const shape = validateStopHookPayload(payload);
    if (!shape.valid) {
      appendDiagnostic(activeConfig.stateDir, {
        event: 'HOOK_STOP_INVALID_PAYLOAD',
        errors: shape.errors,
      });
    } else if (
      payload.terminationReason === 'TERMINAL_CUSTOM_HOOK' &&
      parseNovaseCommand(payload.lastUserInput).matched
    ) {
      // Turno encerrado pelo hook PreInvocation (/novase); flush já executado antes do split.
    } else {
      activeConfig = resolveSessionConfig(payload, baseConfig);
      const result = runBootstrapPipeline({
        payload,
        config: activeConfig,
        dryRun: false,
        waitFlushMs: 250,
        triggerReason: 'hook-stop',
      });
      if (!result.ok) {
        appendDiagnostic(activeConfig.stateDir, {
          event: 'HOOK_STOP_NON_OK',
          reason: result.reason,
          conversationId: payload.conversationId,
        });
      }
    }
  } catch (err) {
    appendDiagnostic(activeConfig.stateDir, {
      event: 'HOOK_STOP_OPERATIONAL_ERROR',
      error: sanitizeDiagnostic(err),
    });
  }

  process.stdout.write(`${JSON.stringify({ decision: 'allow' })}\n`);
  process.exitCode = 0;
}

main();
