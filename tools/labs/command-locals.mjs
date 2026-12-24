/**
 * @fileoverview Planejador e instalador dinâmico de CommandLocals dentro da sandbox (`tools/labs/command-locals.mjs`).
 *
 * Resolve caminhos dinamicamente a partir do diretório efetivamente materializado
 * de cada repositório (ex.: `/workspace/repos/primary-core`), sem hardcoding.
 */

import path from 'node:path';
import { validateSafeSlug } from '../platform/index.mjs';

const SAFE_ENTRYPOINT_PATTERN = /^[a-zA-Z0-9._-]+(?:\/[a-zA-Z0-9._-]+)*$/;
const ALLOWED_RUNTIMES = new Set(['node', 'bash', 'sh']);

/**
 * Planeja a geração dos wrappers de CommandLocals para a sandbox.
 *
 * @param {{
 *   commands?: Array<{ name: string, type: string, repositoryId?: string, entrypoint?: string, runtime?: string }>,
 *   repoDirMap: Map<string, string>,
 *   sandboxBinDir?: string,
 *   validateAfterInstall?: boolean
 * }} options
 */
export function planCommandLocals({
  commands = [],
  repoDirMap,
  sandboxBinDir = '/workspace/.sandbox-bin',
  validateAfterInstall = true,
}) {
  const errors = [];
  const items = [];
  const seenNames = new Set();

  for (const cmd of commands) {
    const safeName = validateSafeSlug(cmd?.name, '');
    if (!safeName || safeName !== cmd?.name) {
      errors.push(`INVALID_COMMAND_NAME:${cmd?.name}`);
      continue;
    }
    if (seenNames.has(safeName)) {
      errors.push(`DUPLICATE_COMMAND_NAME:${safeName}`);
      continue;
    }
    seenNames.add(safeName);

    if (cmd.type === 'repository-entrypoint') {
      const repoDir = repoDirMap instanceof Map ? repoDirMap.get(cmd.repositoryId) : null;
      if (!repoDir) {
        errors.push(`UNKNOWN_COMMAND_REPOSITORY:${safeName}:${cmd.repositoryId}`);
        continue;
      }
      const entry = String(cmd.entrypoint || '').trim();
      if (!entry || path.posix.isAbsolute(entry) || entry.includes('..') || !SAFE_ENTRYPOINT_PATTERN.test(entry)) {
        errors.push(`UNSAFE_COMMAND_ENTRYPOINT:${safeName}:${entry}`);
        continue;
      }
      const runtime = ALLOWED_RUNTIMES.has(cmd.runtime || 'node') ? (cmd.runtime || 'node') : null;
      if (!runtime) {
        errors.push(`UNSUPPORTED_COMMAND_RUNTIME:${safeName}:${cmd.runtime}`);
        continue;
      }

      const targetPath = path.posix.join(repoDir, entry);
      const destPath = path.posix.join(sandboxBinDir, safeName);
      const scriptContent = [
        '#!/usr/bin/env sh',
        'set -eu',
        `exec ${runtime} "${targetPath}" "$@"`,
        '',
      ].join('\n');

      items.push({
        name: safeName,
        repositoryId: cmd.repositoryId,
        runtime,
        targetPath,
        destPath,
        scriptContent,
      });
    } else if (cmd.type !== 'runtime-check') {
      errors.push(`UNSUPPORTED_COMMAND_TYPE:${safeName}:${cmd?.type}`);
    }
  }

  return {
    ok: errors.length === 0,
    errors: [...new Set(errors)],
    sandboxBinDir,
    validateAfterInstall: Boolean(validateAfterInstall),
    items,
  };
}

/**
 * Materializa os CommandLocals dentro da sandbox via `backend`.
 *
 * @param {object} backend
 * @param {string} labId
 * @param {ReturnType<typeof planCommandLocals>} plan
 */
export function executeCommandLocals(backend, labId, plan) {
  if (!plan?.ok) {
    return { ok: false, status: 'BLOCKED', installedCount: 0, errors: plan?.errors || ['INVALID_COMMAND_LOCALS_PLAN'] };
  }
  if (plan.items.length === 0) {
    return { ok: true, status: 'PASS', installedCount: 0, validatedCount: 0, errors: [] };
  }

  const errors = [];
  let installedCount = 0;
  let validatedCount = 0;

  const mkdirRes = backend.exec(labId, ['mkdir', '-p', plan.sandboxBinDir]);
  if (!mkdirRes.ok) {
    return { ok: false, status: 'FAIL', installedCount: 0, errors: [`COMMAND_BIN_DIR_CREATE_FAILED:${mkdirRes.stderr || mkdirRes.exitCode}`] };
  }

  for (const item of plan.items) {
    const trRes = backend.transferContent(labId, { destPath: item.destPath, content: item.scriptContent });
    if (!trRes.ok) {
      errors.push(`COMMAND_TRANSFER_FAILED:${item.name}`);
      continue;
    }
    const chmodRes = backend.exec(labId, ['chmod', '+x', item.destPath]);
    if (!chmodRes.ok) {
      errors.push(`COMMAND_CHMOD_FAILED:${item.name}`);
      continue;
    }
    installedCount += 1;

    if (plan.validateAfterInstall) {
      const chkRes = backend.exec(labId, ['test', '-x', item.destPath]);
      if (!chkRes.ok) errors.push(`COMMAND_VALIDATION_FAILED:${item.name}`);
      else validatedCount += 1;
    }
  }

  return {
    ok: errors.length === 0,
    status: errors.length === 0 ? 'PASS' : 'FAIL',
    installedCount,
    validatedCount,
    errors,
  };
}
