/**
 * @fileoverview Parser JSONL resiliente e sincronização limitada de flush do turno no Antigravity CLI.
 *
 * Responsabilidade:
 * Decodificar buffers JSONL preservando números de linha exatos, distinguindo linhas
 * malformadas no meio do arquivo de uma última linha potencialmente incompleta durante
 * escrita concorrente, e aguardar de forma limitada o flush do turno em `Stop`.
 *
 * Fundamento:
 * O hook `Stop` pode disparar milissegundos antes de o provedor concluir o flush
 * da resposta final no `transcript.jsonl`. A espera é limitada e exige correlação
 * com o último `USER_INPUT` esperado (nunca aceitando resposta antiga como prova).
 *
 * @see ./reader.mjs
 * @see ../../../specs/EVIDENCE.md
 */

import fs from 'node:fs';

const DEFAULT_MAX_LINES = 15000;

/**
 * Faz parsing resiliente de um `Buffer` JSONL.
 *
 * @param {Buffer} buffer Bytes UTF-8 reconstruídos.
 * @param {{ maxLines?: number }} [options]
 */
export function parseJsonlBuffer(buffer, options = {}) {
  const maxLines = options.maxLines ?? DEFAULT_MAX_LINES;
  const text = buffer.toString('utf8');
  const rawLines = text.split(/\r?\n/);
  const endsWithNewline = text.endsWith('\n') || text.endsWith('\r\n');

  const entries = [];
  const limitations = [];
  let nonEmptyCount = 0;

  for (let i = 0; i < rawLines.length; i++) {
    const line = rawLines[i];
    if (!line.trim()) continue;
    nonEmptyCount += 1;

    if (entries.length >= maxLines) {
      limitations.push(`LINE_LIMIT_EXCEEDED:${maxLines}`);
      break;
    }

    const lineNumber = i + 1;
    const isLastNonEmpty = i === rawLines.length - 1 || rawLines.slice(i + 1).every((l) => !l.trim());
    try {
      const parsed = JSON.parse(line);
      entries.push({ lineNumber, ok: true, parsed, rawLine: null });
    } catch {
      const tag = isLastNonEmpty && !endsWithNewline
        ? `INCOMPLETE_TRAILING_LINE:${lineNumber}`
        : `MALFORMED_JSONL_LINE:${lineNumber}`;
      limitations.push(tag);
      entries.push({
        lineNumber,
        ok: false,
        parsed: null,
        rawLine: line.slice(0, 500),
        incomplete: isLastNonEmpty && !endsWithNewline,
      });
    }
  }

  return {
    entries,
    lineCount: nonEmptyCount,
    limitations: [...new Set(limitations)],
  };
}

/**
 * Verifica se o transcript já contém uma resposta do modelo posterior ao turno
 * correspondente a `lastUserInput` (quando informado).
 *
 * @param {Array<{ ok: boolean, parsed: any }>} entries
 * @param {string|null|undefined} lastUserInput
 * @returns {boolean}
 */
export function hasTurnResponseFlushed(entries, lastUserInput) {
  let targetUserIdx = -1;
  for (let i = entries.length - 1; i >= 0; i--) {
    const p = entries[i]?.parsed;
    if (!p) continue;
    if (p.type === 'USER_INPUT') {
      if (!lastUserInput || String(p.content || '').includes(lastUserInput.slice(0, 120))) {
        targetUserIdx = i;
        break;
      }
    }
  }
  if (targetUserIdx === -1) return false;
  for (let i = targetUserIdx + 1; i < entries.length; i++) {
    const p = entries[i]?.parsed;
    if (p?.type === 'PLANNER_RESPONSE') return true;
  }
  return false;
}

/**
 * Espera síncrona limitada (polling curto com teto máximo) para flush do turno
 * durante acionamento real do hook `Stop`, sem bloquear indefinidamente o agente.
 *
 * @param {{
 *   transcriptPath: string,
 *   lastUserInput?: string|null,
 *   maxWaitMs?: number,
 *   stepMs?: number
 * }} params
 */
export function waitForTurnFlush({
  transcriptPath,
  lastUserInput = null,
  maxWaitMs = 250,
  stepMs = 25,
}) {
  if (!transcriptPath || !fs.existsSync(transcriptPath) || maxWaitMs <= 0) {
    return { flushed: false, waitedMs: 0 };
  }
  const start = Date.now();
  const sab = new SharedArrayBuffer(4);
  const int32 = new Int32Array(sab);

  while (true) {
    try {
      const buf = fs.readFileSync(transcriptPath);
      const parsed = parseJsonlBuffer(buf);
      if (hasTurnResponseFlushed(parsed.entries, lastUserInput)) {
        return { flushed: true, waitedMs: Date.now() - start };
      }
    } catch {
      return { flushed: false, waitedMs: Date.now() - start };
    }
    const elapsed = Date.now() - start;
    if (elapsed >= maxWaitMs) {
      return { flushed: false, waitedMs: elapsed };
    }
    Atomics.wait(int32, 0, 0, Math.min(stepMs, maxWaitMs - elapsed));
  }
}
