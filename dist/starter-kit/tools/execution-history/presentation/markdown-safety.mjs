/**
 * @fileoverview Sanitização reversível de Markdown embutido para representação única em cronologia.
 *
 * Responsabilidade:
 * Demover headings `#`/`##`/`###` fora de cercas para `####`..`######`, neutralizar HTML ativo,
 * URIs perigosas e cercas não fechadas, registrando um mapa determinístico de transformações
 * reversíveis para reconstrução exata quando não houver alteração de segurança irreversível.
 *
 * Fundamento (§12, §16, §20):
 * - A segurança da apresentação prevalece sobre a conveniência de renderização.
 * - Se ocorrer escape de HTML, bloqueio de handler, bloqueio de URI, fechamento automático
 *   de cerca, `\r` ou presença da sentinela `<!-- eh:inline:end`, `hasIrreversibleTransform`
 *   é marcado como `true` para forçar armazenamento bruto em `Conteúdos integrais únicos`.
 *
 * @see ../export/markdown.mjs
 * @see ./content-store.mjs
 */

const ACTIVE_HTML_TAG_RE = /<(\/?)(script|iframe|object|embed|style|form|input|button|textarea|select|img|svg|math|link|meta|base|a)(\b[^>]*)>/gi;
const INLINE_EVENT_HANDLER_RE = /\bon[a-z]+\s*=/gi;
const UNSAFE_URI_RE = /\]\(\s*(?:javascript|vbscript|data):/gi;
const INLINE_SENTINEL_RE = /<!--\s*eh:inline:(?:start|end)\b/;

/**
 * Sanitiza Markdown embutido retornando o texto seguro e o mapa de headings demovidos.
 *
 * @param {string} rawText Texto bruto não confiável.
 * @returns {{
 *   sanitized: string,
 *   demotedHeadings: Array<[number, number]>,
 *   hasIrreversibleTransform: boolean
 * }}
 */
export function sanitizeEmbeddedMarkdownWithMap(rawText) {
  const input = String(rawText ?? '');
  const hasCarriageReturn = input.includes('\r');
  const hasNullByte = input.includes('\0');
  const hasInlineSentinel = INLINE_SENTINEL_RE.test(input);
  const lines = input.split(/\r?\n/);
  const out = [];
  const demotedHeadings = [];
  let activeFenceChar = null;
  let activeFenceLen = 0;
  let hasIrreversibleTransform = hasCarriageReturn || hasNullByte || hasInlineSentinel;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const fenceMatch = line.match(/^([`~]{3,})(.*)$/);
    if (fenceMatch) {
      const marker = fenceMatch[1];
      const char = marker[0];
      const len = marker.length;
      if (!activeFenceChar) {
        activeFenceChar = char;
        activeFenceLen = len;
        out.push(line);
        continue;
      }
      if (char === activeFenceChar && len >= activeFenceLen && fenceMatch[2].trim() === '') {
        activeFenceChar = null;
        activeFenceLen = 0;
        out.push(line);
        continue;
      }
    }

    if (activeFenceChar) {
      out.push(line);
      continue;
    }

    let safeLine = line;
    // Demote headings de nível 1..3 para 4..6 fora de cercas para nunca conflitar com seções/âncoras canônicas.
    const hMatch = safeLine.match(/^(#{1,3})(\s+.*)$/);
    if (hMatch) {
      const origLevel = hMatch[1].length;
      const newLevel = Math.min(6, origLevel + 3);
      demotedHeadings.push([i, origLevel]);
      safeLine = `${'#'.repeat(newLevel)}${hMatch[2]}`;
    }

    const beforeSecurity = safeLine;
    safeLine = safeLine
      .replace(ACTIVE_HTML_TAG_RE, (full) => `&lt;${full.slice(1)}`)
      .replace(INLINE_EVENT_HANDLER_RE, 'data-blocked-handler=')
      .replace(UNSAFE_URI_RE, '](blocked:');

    if (safeLine !== beforeSecurity) {
      hasIrreversibleTransform = true;
    }

    out.push(safeLine);
  }

  if (activeFenceChar) {
    out.push(activeFenceChar.repeat(activeFenceLen));
    hasIrreversibleTransform = true;
  }

  return {
    sanitized: out.join('\n'),
    demotedHeadings,
    hasIrreversibleTransform,
  };
}

/**
 * Sanitiza Markdown embutido produzido por agentes ou usuários.
 *
 * @param {string} rawText
 * @returns {string}
 */
export function sanitizeEmbeddedMarkdown(rawText) {
  return sanitizeEmbeddedMarkdownWithMap(rawText).sanitized;
}

/**
 * Reconstrói o texto original a partir do trecho sanitizado na cronologia e dos
 * metadados de demote reversível.
 *
 * @param {string} sanitizedText
 * @param {{ demotedHeadings?: Array<[number, number]>, prefix?: string, suffix?: string }} [meta]
 * @returns {string}
 */
export function reconstructFromEmbeddedMarkdown(sanitizedText, meta = {}) {
  const lines = String(sanitizedText ?? '').split('\n');
  const demoted = Array.isArray(meta.demotedHeadings) ? meta.demotedHeadings : [];
  for (const [lineIdx, origLevel] of demoted) {
    if (typeof lineIdx !== 'number' || lineIdx < 0 || lineIdx >= lines.length) continue;
    const expectedDemoted = '#'.repeat(Math.min(6, origLevel + 3));
    if (lines[lineIdx].startsWith(expectedDemoted)) {
      lines[lineIdx] = `${'#'.repeat(origLevel)}${lines[lineIdx].slice(expectedDemoted.length)}`;
    }
  }
  const core = lines.join('\n');
  return `${meta.prefix || ''}${core}${meta.suffix || ''}`;
}
