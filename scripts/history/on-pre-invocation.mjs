/**
 * @fileoverview Handler do lifecycle hook `PreInvocation` para `/corte` e `/retomar`.
 *
 * Responsabilidade:
 * Interceptar comandos `/corte` (opcional `--final` / `--seal` e motivo) e `/retomar`
 * antes de chamar o modelo (`invocationNum === 0`, custo 0 tokens), executando o corte
 * ou retomada no `stateDir` correspondente e encerrando o turno com feedback inline.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  appendDiagnostic,
  muteConversation,
  registerActiveSession,
  resolveBootstrapConfig,
  runBootstrapPipeline,
  sanitizeDiagnostic,
  unmuteConversation,
} from '../../tools/execution-history/index.mjs';

const WORKSPACE_ROOT_FROM_SCRIPT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

function emptyResult() {
  return { injectSteps: [], terminationBehavior: '' };
}

function userNoticeResult(markdown) {
  return {
    injectSteps: [
      {
        systemMessage: {
          systemMessage: '',
          metadata: { user_markdown: markdown },
        },
      },
    ],
    terminationBehavior: 'terminate',
  };
}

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

function main() {
  let out = emptyResult();
  const config = resolveActiveConfig();

  try {
    const raw = fs.readFileSync(0, 'utf8');
    const payload = raw.trim() ? JSON.parse(raw) : {};

    if (Number(payload?.invocationNum || 0) > 0) {
      process.stdout.write(`${JSON.stringify(out)}\n`);
      process.exitCode = 0;
      return;
    }

    if (payload?.conversationId) {
      registerActiveSession(config.stateDir, payload.conversationId);
    }

    const rawUserText =
      typeof payload?.lastUserInput === 'string' && payload.lastUserInput.trim()
        ? payload.lastUserInput
        : extractLastUserText(payload?.transcriptPath);

    const trimmed = String(rawUserText || '').trim();
    const isCorteMarker = trimmed.includes('<!-- EH_CMD:CORTE -->');
    const isRetomarMarker = trimmed.includes('<!-- EH_CMD:RETOMAR -->');
    const corteMatch = trimmed.match(/^(?:\/|!)corte(?:\s+(.*))?$/i);
    const retomarMatch = trimmed.match(/^(?:\/|!)retomar$/i);

    if ((corteMatch || isCorteMarker) && payload?.conversationId) {
      const { seal, reason, cutScope } = parseCorteArgs(corteMatch ? corteMatch[1] : '');
      let cutSnapshot = null;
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
        }
      }

      const muteRes = muteConversation(config.stateDir, payload.conversationId, {
        reason,
        seal,
        cutRelativePath: cutSnapshot?.relativePath || null,
      });

      if (muteRes.ok) {
        const loc = cutSnapshot?.relativePath ? `\n- Snapshot salvo em: \`${cutSnapshot.relativePath}\`` : '';
        const scopeMode = cutSnapshot?.scope?.mode || cutScope?.mode || 'delta';
        const scopeInfo = `\n- Escopo do snapshot: \`${scopeMode}\``;
        const modeLabel = seal ? 'Corte **final (selado)**' : `Corte #${muteRes.session.cutCount}`;
        out = userNoticeResult(
          `${modeLabel} aplicado para a sessão \`${payload.conversationId}\`.${loc}${scopeInfo}\n- Novos turnos não serão gravados no Markdown até \`/retomar\`.`,
        );
      } else {
        out = userNoticeResult(`Não foi possível aplicar \`/corte\`: \`${muteRes.reason}\`.`);
      }
    } else if ((retomarMatch || isRetomarMarker) && payload?.conversationId) {
      const res = unmuteConversation(config.stateDir, payload.conversationId);
      if (res.ok) {
        out = userNoticeResult(
          `Registro retomado para a sessão \`${payload.conversationId}\`. O trecho anterior ao \`/retomar\` permanece omitido no Markdown.`,
        );
      } else if (res.reason === 'SESSION_SEALED_CANNOT_RESUME') {
        out = userNoticeResult(
          `Retomada **bloqueada**: a sessão \`${payload.conversationId}\` está **selada** (\`${res.sealedReason || 'SEALED'}\`).`,
        );
      } else {
        out = userNoticeResult(
          `Nenhum corte ativo nesta sessão (\`${res.reason}\`).`,
        );
      }
    }
  } catch (err) {
    appendDiagnostic(config.stateDir, {
      event: 'HOOK_PRE_INVOCATION_ERROR',
      error: sanitizeDiagnostic(err),
    });
    out = emptyResult();
  }

  process.stdout.write(`${JSON.stringify(out)}\n`);
  process.exitCode = 0;
}

main();
