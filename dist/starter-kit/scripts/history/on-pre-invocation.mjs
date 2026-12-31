/**
 * @fileoverview Handler do lifecycle hook `PreInvocation` para `/novase`, `/corte` e `/retomar`.
 *
 * Responsabilidade:
 * Interceptar comandos `/novase [título]`, `/corte` (opcional `--final` / `--seal` e motivo)
 * e `/retomar` antes de chamar o modelo (`invocationNum === 0`, custo 0 tokens), executando
 * a divisão lógica ou corte/retomada no `stateDir` correspondente e encerrando o turno.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  appendDiagnostic,
  getActiveSessionSegment,
  getSegmentByLogicalId,
  muteConversation,
  NOVASE_COMMAND_MARKER,
  parseNovaseCommand,
  readRegistryReadOnly,
  registerActiveSession,
  resolveBootstrapConfig,
  runBootstrapPipeline,
  sanitizeDiagnostic,
  startNewLogicalSession,
  unmuteConversation,
} from '../../tools/execution-history/index.mjs';

const WORKSPACE_ROOT_FROM_SCRIPT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

function emptyResult() {
  return { injectSteps: [], terminationBehavior: '' };
}

function userNoticeResult(markdown, systemMessage = '') {
  return {
    injectSteps: [
      {
        systemMessage: {
          systemMessage,
          metadata: { user_markdown: markdown },
        },
      },
    ],
    terminationBehavior: 'terminate',
  };
}

function extractLastUserText(transcriptPath) {
  if (typeof transcriptPath !== 'string' || !transcriptPath || !fs.existsSync(transcriptPath)) {
    return null;
  }
  const raw = fs.readFileSync(transcriptPath, 'utf8');
  const lines = raw.split(/\r?\n/).filter(Boolean);
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    try {
      const item = JSON.parse(lines[i]);
      const isUser =
        item?.type === 'user' ||
        item?.type === 'user_input' ||
        item?.type === 'user_message' ||
        item?.source === 'user' ||
        item?.role === 'user';
      if (!isUser) continue;
      if (typeof item.content === 'string') return item.content;
      if (typeof item.text === 'string') return item.text;
      if (Array.isArray(item.content)) {
        const textPart = item.content.find((p) => typeof p?.text === 'string');
        if (textPart) return textPart.text;
      }
    } catch {
      // Ignora linha malformada
    }
  }
  return null;
}

function parseCorteArgs(rawArgs) {
  const tokens = String(rawArgs || '').trim().split(/\s+/).filter(Boolean);
  let seal = false;
  let mode = 'delta';
  let lastTurns = null;
  let since = null;
  let until = null;
  const reasonParts = [];
  for (let i = 0; i < tokens.length; i += 1) {
    const tok = tokens[i];
    if (tok === '--final' || tok === '--seal') {
      seal = true;
    } else if (tok === '--full') {
      mode = 'full';
    } else if (tok === '--delta') {
      mode = 'delta';
    } else if ((tok === '--last-turns' || tok === '--ultimos') && tokens[i + 1]) {
      const n = Number.parseInt(tokens[i + 1], 10);
      if (Number.isInteger(n) && n >= 1) lastTurns = n;
      i += 1;
    } else if (tok === '--since' && tokens[i + 1]) {
      since = tokens[i + 1];
      i += 1;
    } else if (tok === '--until' && tokens[i + 1]) {
      until = tokens[i + 1];
      i += 1;
    } else {
      reasonParts.push(tok);
    }
  }
  const effectiveMode = lastTurns !== null ? 'last-turns' : (since || until ? 'range' : mode);
  return {
    seal,
    reason: reasonParts.join(' ').trim() || null,
    cutScope: { mode: effectiveMode, lastTurns, since, until },
  };
}

function resolvePhysicalRootId(stateDir, conversationId) {
  const registry = readRegistryReadOnly(stateDir);
  const parentIndex = registry?.parentIndex || {};
  let current = conversationId;
  const seen = new Set([current]);
  while (parentIndex[current] && !seen.has(parentIndex[current])) {
    current = parentIndex[current];
    seen.add(current);
  }
  const byLogical = getSegmentByLogicalId(stateDir, current);
  return byLogical?.physicalConversationId || current;
}

/**
 * Processa o payload do hook `PreInvocation` usando a configuração informada.
 *
 * @param {any} payload Payload JSON recebido via `stdin`.
 * @param {import('../../tools/execution-history/config.mjs').BootstrapConfig} config Configuração resolvida.
 * @returns {{ injectSteps: any[], terminationBehavior: string }} Resultado no contrato `PreInvocationHookResult`.
 */
export function handlePreInvocation(payload, config) {
  let out = emptyResult();

  try {
    if (Number(payload?.invocationNum || 0) !== 0) {
      return out;
    }

    const rawUserText =
      typeof payload?.lastUserInput === 'string' && payload.lastUserInput.trim()
        ? payload.lastUserInput
        : extractLastUserText(payload?.transcriptPath);

    const trimmed = String(rawUserText || '').trim();
    const novase = parseNovaseCommand(trimmed);
    const isCorteMarker = trimmed.includes('<!-- EH_CMD:CORTE -->');
    const isRetomarMarker = trimmed.includes('<!-- EH_CMD:RETOMAR -->');
    const corteMatch = trimmed.match(/^(?:\/|!)corte(?:\s+(.*))?$/i);
    const retomarMatch = trimmed.match(/^(?:\/|!)retomar$/i);

    if (novase.matched && payload?.conversationId) {
      try {
        runBootstrapPipeline({
          payload,
          config,
          dryRun: false,
          waitFlushMs: 0,
          requireTranscriptPath: Boolean(payload.transcriptPath),
          triggerReason: 'pre-novase-flush',
        });

        const physicalRootId = resolvePhysicalRootId(config.stateDir, payload.conversationId);
        const splitRes = startNewLogicalSession(config.stateDir, physicalRootId, {
          title: novase.title,
        });
        if (splitRes.ok) {
          return userNoticeResult(
            `✅ **Execution History:** Nova sessão iniciada (\`${splitRes.shortId}\`). A sessão anterior foi preservada; as próximas interações serão registradas em um novo arquivo em \`sessions/\`.`,
            NOVASE_COMMAND_MARKER,
          );
        }
        appendDiagnostic(config.stateDir, {
          event: 'HOOK_PRE_INVOCATION_NOVASE_FAILED',
          reason: splitRes.reason || 'UNKNOWN',
        });
      } catch (err) {
        appendDiagnostic(config.stateDir, {
          event: 'HOOK_PRE_INVOCATION_NOVASE_ERROR',
          error: sanitizeDiagnostic(err),
        });
      }
      return emptyResult();
    }

    if (payload?.conversationId) {
      const activeSplit = getActiveSessionSegment(config.stateDir, payload.conversationId);
      const effectiveId = activeSplit?.activeLogicalId || payload.conversationId;
      registerActiveSession(config.stateDir, effectiveId);

      if (corteMatch || isCorteMarker) {
        const { seal, reason, cutScope } = parseCorteArgs(corteMatch ? corteMatch[1] : '');
        let cutSnapshot = null;
        let cutFailureReason = null;
        if (payload.transcriptPath) {
          const cutRes = runBootstrapPipeline({
            payload,
            config,
            saveCutSnapshot: true,
            ignoreMute: true,
            cutScope,
            requireTranscriptPath: true,
            triggerReason: 'hook-pre-invocation-cut',
          });
          if (cutRes.ok && cutRes.cut) {
            cutSnapshot = cutRes.cut;
          } else {
            cutFailureReason =
              cutRes.reason ||
              (Array.isArray(cutRes.limitations) && cutRes.limitations.length > 0
                ? cutRes.limitations.join(',')
                : null) ||
              'CUT_SNAPSHOT_FAILED';
          }
        } else {
          cutFailureReason = 'MISSING_TRANSCRIPT_PATH';
        }

        const muteRes = muteConversation(config.stateDir, effectiveId, {
          reason,
          seal,
          cutRelativePath: cutSnapshot?.relativePath || null,
        });

        if (muteRes.ok) {
          const loc = cutSnapshot?.relativePath ? `\n- Snapshot salvo em: \`${cutSnapshot.relativePath}\`` : '';
          const failureNote = !cutSnapshot && cutFailureReason ? `\n- Aviso: snapshot não gerado (\`${cutFailureReason}\`).` : '';
          const scopeMode = cutSnapshot?.scope?.mode || cutScope?.mode || 'delta';
          const scopeInfo = `\n- Escopo do snapshot: \`${scopeMode}\``;
          const modeLabel = seal ? 'Corte **final (selado)**' : `Corte #${muteRes.session.cutCount}`;
          out = userNoticeResult(
            `${modeLabel} aplicado para a sessão \`${effectiveId}\`.${loc}${failureNote}${scopeInfo}\n- Novos turnos não serão gravados no Markdown até \`/retomar\`.`,
          );
        } else {
          out = userNoticeResult(`Não foi possível aplicar \`/corte\`: \`${muteRes.reason}\`.`);
        }
      } else if (retomarMatch || isRetomarMarker) {
        const res = unmuteConversation(config.stateDir, effectiveId);
        if (res.ok) {
          out = userNoticeResult(
            `Registro retomado para a sessão \`${effectiveId}\`. O trecho anterior ao \`/retomar\` permanece omitido no Markdown.`,
          );
        } else if (res.reason === 'SESSION_SEALED_CANNOT_RESUME') {
          out = userNoticeResult(
            `Retomada **bloqueada**: a sessão \`${effectiveId}\` está **selada** (\`${res.sealedReason || 'SEALED'}\`).`,
          );
        } else {
          out = userNoticeResult(
            `Nenhum corte ativo nesta sessão (\`${res.reason}\`).`,
          );
        }
      }
    }
  } catch (err) {
    appendDiagnostic(config.stateDir, {
      event: 'HOOK_PRE_INVOCATION_ERROR',
      error: sanitizeDiagnostic(err),
    });
    out = emptyResult();
  }

  return out;
}

function main() {
  const config = resolveBootstrapConfig({ expectedWorkspaceRoot: WORKSPACE_ROOT_FROM_SCRIPT });
  let out = emptyResult();
  try {
    const raw = fs.readFileSync(0, 'utf8');
    const payload = raw.trim() ? JSON.parse(raw) : {};
    out = handlePreInvocation(payload, config);
  } catch (err) {
    appendDiagnostic(config.stateDir, {
      event: 'HOOK_PRE_INVOCATION_STDIN_ERROR',
      error: sanitizeDiagnostic(err),
    });
    out = emptyResult();
  }

  process.stdout.write(`${JSON.stringify(out)}\n`);
  process.exitCode = 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
