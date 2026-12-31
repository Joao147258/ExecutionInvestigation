/**
 * @fileoverview Handler local do hook `PreInvocation` com suporte ao escopo `ambiente` (`records/ambiente/`).
 *
 * Não é incluído no Starter Kit (`dist/starter-kit/`).
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  appendDiagnostic,
  resolveBootstrapConfig,
  sanitizeDiagnostic,
} from '../tools/execution-history/index.mjs';
import { handlePreInvocation } from './history/on-pre-invocation.mjs';

const WORKSPACE_ROOT_FROM_SCRIPT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function parseAllowedWorkspacesEnv(raw) {
  if (raw === undefined || raw === '') {
    return { ok: true, list: [] };
  }
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return { ok: false, list: [], error: 'INVALID_AMBIENTE_ALLOWED_WORKSPACES:not_array' };
    }
    if (parsed.some((item) => typeof item !== 'string' || item.trim().length === 0)) {
      return { ok: false, list: [], error: 'INVALID_AMBIENTE_ALLOWED_WORKSPACES:invalid_element' };
    }
    return { ok: true, list: parsed.map((item) => item.trim()) };
  } catch {
    return { ok: false, list: [], error: 'INVALID_AMBIENTE_ALLOWED_WORKSPACES:invalid_json' };
  }
}

function resolveActiveConfig() {
  const baseConfig = resolveBootstrapConfig({ expectedWorkspaceRoot: WORKSPACE_ROOT_FROM_SCRIPT });
  if (process.env.EH_SESSION_SCOPE === 'ambiente') {
    const parsedEnv = parseAllowedWorkspacesEnv(process.env.AMBIENTE_ALLOWED_WORKSPACES);
    if (!parsedEnv.ok) {
      appendDiagnostic(baseConfig.stateDir, {
        event: 'HOOK_PRE_INVOCATION_INVALID_ALLOWED_WORKSPACES',
        error: parsedEnv.error,
      });
    }
    return resolveBootstrapConfig({
      expectedWorkspaceRoot: WORKSPACE_ROOT_FROM_SCRIPT,
      projectName: `${baseConfig.projectName} (Ambiente)`,
      projectIdentifier: `${baseConfig.projectIdentifier}-ambiente`,
      directoryKey: `${baseConfig.directoryKey}-ambiente`,
      mirrorDir: path.join(WORKSPACE_ROOT_FROM_SCRIPT, 'records', 'ambiente'),
      ...(parsedEnv.list.length > 0 ? { allowedAdditionalWorkspaces: parsedEnv.list } : {}),
    });
  }
  return baseConfig;
}

function main() {
  const config = resolveActiveConfig();
  let out = { injectSteps: [], terminationBehavior: '' };
  try {
    const raw = fs.readFileSync(0, 'utf8');
    const payload = raw.trim() ? JSON.parse(raw) : {};
    out = handlePreInvocation(payload, config);
  } catch (err) {
    appendDiagnostic(config.stateDir, {
      event: 'HOOK_PRE_INVOCATION_ERROR',
      error: sanitizeDiagnostic(err),
    });
  }

  process.stdout.write(`${JSON.stringify(out)}\n`);
  process.exitCode = 0;
}

main();
