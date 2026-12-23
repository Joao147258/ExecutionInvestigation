/**
 * @fileoverview Handler fino do lifecycle hook `SessionStart` do Antigravity CLI.
 *
 * Responsabilidade:
 * Registrar a sessão ativa e selar automaticamente qualquer sessão anterior que
 * tenha ficado cortada (`MUTED`), impedindo retomada acidental em sessão nova.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  appendDiagnostic,
  registerActiveSession,
  resolveBootstrapConfig,
  sanitizeDiagnostic,
} from '../../tools/execution-history/index.mjs';

const WORKSPACE_ROOT_FROM_SCRIPT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

function resolveActiveConfig() {
  const baseConfig = resolveBootstrapConfig({ expectedWorkspaceRoot: WORKSPACE_ROOT_FROM_SCRIPT });
  if (process.env.EH_SESSION_SCOPE === 'ambiente') {
    return resolveBootstrapConfig({
      expectedWorkspaceRoot: WORKSPACE_ROOT_FROM_SCRIPT,
      projectName: `${baseConfig.projectName} (Ambiente)`,
      projectIdentifier: `${baseConfig.projectIdentifier}-ambiente`,
      directoryKey: `${baseConfig.directoryKey}-ambiente`,
      mirrorDir: path.join(WORKSPACE_ROOT_FROM_SCRIPT, 'records', 'ambiente'),
    });
  }
  return baseConfig;
}

function main() {
  const config = resolveActiveConfig();
  try {
    const raw = fs.readFileSync(0, 'utf8');
    const payload = raw.trim() ? JSON.parse(raw) : {};
    if (payload?.conversationId) {
      const res = registerActiveSession(config.stateDir, payload.conversationId);
      if (res.sealedPreviousId) {
        appendDiagnostic(config.stateDir, {
          event: 'SESSION_SEALED_ON_NEW_SESSION_START',
          sealedConversationId: res.sealedPreviousId,
          newConversationId: payload.conversationId,
        });
      }
    }
  } catch (err) {
    appendDiagnostic(config.stateDir, {
      event: 'HOOK_SESSION_START_ERROR',
      error: sanitizeDiagnostic(err),
    });
  }

  process.stdout.write('{}\n');
  process.exitCode = 0;
}

main();
