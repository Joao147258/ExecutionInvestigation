/**
 * @fileoverview Handler fino do lifecycle hook `Stop` do Antigravity CLI.
 *
 * Responsabilidade:
 * Ler o payload JSON do `stdin`, resolver a configuração a partir do workspace do
 * projeto (sem depender de `process.cwd()` como raiz), validar o contrato, acionar
 * o pipeline e responder estritamente no contrato protojson do CLI.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  appendDiagnostic,
  parseNovaseCommand,
  resolveBootstrapConfig,
  runBootstrapPipeline,
  sanitizeDiagnostic,
  validateStopHookPayload,
} from '../../tools/execution-history/index.mjs';

const WORKSPACE_ROOT_FROM_SCRIPT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

function main() {
  const config = resolveBootstrapConfig({ expectedWorkspaceRoot: WORKSPACE_ROOT_FROM_SCRIPT });
  try {
    const raw = fs.readFileSync(0, 'utf8');
    const payload = JSON.parse(raw);
    const shape = validateStopHookPayload(payload);
    if (!shape.valid) {
      appendDiagnostic(config.stateDir, {
        event: 'HOOK_STOP_INVALID_PAYLOAD',
        errors: shape.errors,
      });
    } else if (
      payload.terminationReason === 'TERMINAL_CUSTOM_HOOK' &&
      parseNovaseCommand(payload.lastUserInput).matched
    ) {
      // Turno encerrado pelo hook PreInvocation (/novase); flush já executado antes do split.
    } else {
      const result = runBootstrapPipeline({
        payload,
        config,
        dryRun: false,
        waitFlushMs: 250,
        triggerReason: 'hook-stop',
      });
      if (!result.ok) {
        appendDiagnostic(config.stateDir, {
          event: 'HOOK_STOP_NON_OK',
          reason: result.reason,
          conversationId: payload.conversationId,
        });
      }
    }
  } catch (err) {
    appendDiagnostic(config.stateDir, {
      event: 'HOOK_STOP_OPERATIONAL_ERROR',
      error: sanitizeDiagnostic(err),
    });
  }

  process.stdout.write(`${JSON.stringify({ decision: 'allow' })}\n`);
  process.exitCode = 0;
}

main();
