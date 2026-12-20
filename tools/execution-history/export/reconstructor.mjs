/**
 * @fileoverview Reconstrução determinística de eventos e conteúdos a partir de Markdown v2.1.
 *
 * Responsabilidade:
 * Parsear de forma consciente de cercas de código o documento Markdown v2.1 autossuficiente,
 * extrair envelopes de eventos, blocos inline reversíveis e entradas do Content Store (`C001..`),
 * validar integridade SHA-256, bytes, ausência de ciclos/referências quebradas e comprovar
 * equivalência canônica round-trip com os eventos originais.
 *
 * Pré-condições:
 * - Documento no formato v2.1 gerado por `renderCanonicalMarkdown`.
 *
 * Pós-condições:
 * - Retorna `{ ok, errors, events, contentEntries, inlineBlocks, sessionMap, sourceMap }`.
 * - Qualquer adulteração de conteúdo, hash, referência inexistente, ciclo ou perda de
 *   proveniência resulta em `ok: false` com códigos de erro determinísticos.
 *
 * @see ./markdown.mjs
 * @see ../presentation/content-store.mjs
 * @see ../presentation/markdown-safety.mjs
 */

import { reconstructFromEmbeddedMarkdown } from '../presentation/markdown-safety.mjs';
import { canonicalStringify, sha256Hex } from '../storage/atomic.mjs';

const INLINE_START_RE = /^<!--\s*eh:inline:start\s+event="([^"]+)"\s*-->$/;
const INLINE_END_RE = /^<!--\s*eh:inline:end\s+event="([^"]+)"\s*-->$/;

function parseSessionAndSourceMaps(lines) {
  const sessionMap = new Map();
  const sourceMap = new Map();
  let currentSection = null;
  let fenceChar = null;
  let fenceLen = 0;

  for (const line of lines) {
    const fm = line.match(/^([`~]{3,})(.*)$/);
    if (fm) {
      if (!fenceChar) {
        fenceChar = fm[1][0];
        fenceLen = fm[1].length;
        continue;
      }
      if (fm[1][0] === fenceChar && fm[1].length >= fenceLen && fm[2].trim() === '') {
        fenceChar = null;
        fenceLen = 0;
        continue;
      }
    }
    if (fenceChar) continue;

    if (line.startsWith('### ')) {
      currentSection = line.slice(4).trim();
      continue;
    }
    if (line.startsWith('## ')) {
      currentSection = null;
      continue;
    }

    if (currentSection === 'Mapa de sessões') {
      const m = line.match(/^- `([^`]+)` — `([^`]+)`/);
      if (m) sessionMap.set(m[1], m[2]);
    } else if (currentSection === 'Fontes utilizadas') {
      const m = line.match(/^- `([^`]+)` \(`[^`]+`\) — `([^`]+)`/);
      if (m) sourceMap.set(m[1], m[2]);
    }
  }

  return { sessionMap, sourceMap };
}

function readNextFence(lines, startIdx) {
  let i = startIdx;
  while (i < lines.length && lines[i].trim() === '') i += 1;
  if (i >= lines.length) return null;

  const openMatch = lines[i].match(/^([`~]{3,})(.*)$/);
  if (!openMatch) return null;

  const char = openMatch[1][0];
  const len = openMatch[1].length;
  const lang = openMatch[2].trim();
  const body = [];
  i += 1;
  while (i < lines.length) {
    const closeMatch = lines[i].match(/^([`~]{3,})(.*)$/);
    if (
      closeMatch &&
      closeMatch[1][0] === char &&
      closeMatch[1].length >= len &&
      closeMatch[2].trim() === ''
    ) {
      return { lang, text: body.join('\n'), nextIdx: i + 1 };
    }
    body.push(lines[i]);
    i += 1;
  }
  return null;
}

/**
 * Extrai e reconstrói eventos e conteúdos a partir de um documento Markdown v2.1.
 *
 * @param {string} markdown Conteúdo Markdown bruto.
 * @returns {{
 *   ok: boolean,
 *   errors: string[],
 *   events: Array<object>,
 *   contentEntries: Map<string, object>,
 *   inlineBlocks: Map<string, string>,
 *   sessionMap: Map<string, string>,
 *   sourceMap: Map<string, string>
 * }}
 */
export function reconstructCanonicalFromMarkdown(markdown) {
  const errors = [];
  const lines = String(markdown ?? '').split(/\r?\n/);
  const { sessionMap, sourceMap } = parseSessionAndSourceMaps(lines);

  const inlineBlocks = new Map();
  const contentEntries = new Map();
  const eventEnvelopes = [];

  let activeInlineId = null;
  let activeInlineLines = [];
  let fenceChar = null;
  let fenceLen = 0;
  let currentH2 = null;
  let currentH3 = null;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];

    if (activeInlineId !== null) {
      const endMatch = line.match(INLINE_END_RE);
      if (endMatch && endMatch[1] === activeInlineId) {
        inlineBlocks.set(activeInlineId, activeInlineLines.join('\n'));
        activeInlineId = null;
        activeInlineLines = [];
      } else {
        activeInlineLines.push(line);
      }
      continue;
    }

    const fm = line.match(/^([`~]{3,})(.*)$/);
    if (fm) {
      if (!fenceChar) {
        fenceChar = fm[1][0];
        fenceLen = fm[1].length;
        continue;
      }
      if (fm[1][0] === fenceChar && fm[1].length >= fenceLen && fm[2].trim() === '') {
        fenceChar = null;
        fenceLen = 0;
        continue;
      }
    }
    if (fenceChar) continue;

    const startMatch = line.match(INLINE_START_RE);
    if (startMatch) {
      const evId = startMatch[1];
      if (inlineBlocks.has(evId)) {
        errors.push(`DUPLICATE_INLINE_BLOCK:${evId}`);
      }
      activeInlineId = evId;
      activeInlineLines = [];
      continue;
    }

    if (line.startsWith('## ')) {
      currentH2 = line.slice(3).trim();
      currentH3 = null;
      continue;
    }
    if (line.startsWith('### ')) {
      currentH3 = line.slice(4).trim();
      continue;
    }

    if (currentH2 === 'Evidências detalhadas' && currentH3 === 'Identificação dos eventos' && line.startsWith('#### ev-')) {
      const eventId = line.slice('#### ev-'.length).trim();
      const metaLine = lines[i + 1] || '';
      const fence = readNextFence(lines, i + 2);
      if (!fence) {
        errors.push(`MISSING_EVENT_ENVELOPE:${eventId}`);
        continue;
      }
      let envelope;
      try {
        envelope = JSON.parse(fence.text);
      } catch {
        errors.push(`INVALID_EVENT_ENVELOPE_JSON:${eventId}`);
        i = fence.nextIdx - 1;
        continue;
      }

      const orderMatch = metaLine.match(/\[#(\d+)\]\*\*\s+`([^`]+)`\s+\(`([^`]+)`\)/);
      const sessMatch = metaLine.match(/\*\*Sessão:\*\*\s+`([^`]+)`/);
      const turnMatch = metaLine.match(/\*\*Turno:\*\*\s+(?:\[T(\d+)\]\(#turno-\d+\)|`n\/a`)/);
      const stateMatch = metaLine.match(/\*\*Estado:\*\*\s+`([^`]+)`/);
      const srcMatch = metaLine.match(/\*\*Origem:\*\*\s+`([^`]+)`\s+\(L([^,]+),\s+S([^)]+)\)/);
      const corrMatch = metaLine.match(/\*\*Correlação:\*\*\s+`([^`]+)`/);
      const limSectionMatch = metaLine.match(/\*\*Limitações:\*\*\s+([^|]+)/);
      const parsedLimitations = [];
      if (limSectionMatch) {
        const limMatches = limSectionMatch[1].matchAll(/`([^`]+)`/g);
        for (const lm of limMatches) parsedLimitations.push(lm[1]);
      }

      eventEnvelopes.push({
        eventId,
        consolidatedOrder: envelope.consolidatedOrder ?? (orderMatch ? Number(orderMatch[1]) : null),
        observedOrder: envelope.observedOrder ?? null,
        canonicalType: envelope.canonicalType || (orderMatch ? orderMatch[2] : null),
        nativeType: envelope.nativeType || envelope.canonicalType || (orderMatch ? orderMatch[2] : null),
        category: envelope.category || (orderMatch ? orderMatch[3] : null),
        sessionRef: envelope.sessionRef || (sessMatch ? sessMatch[1] : null),
        sessionId: envelope.sessionId || sessionMap.get(sessMatch?.[1]) || sessMatch?.[1] || null,
        turn: envelope.turn ?? (turnMatch && turnMatch[1] ? Number(turnMatch[1]) : null),
        timestamp: envelope.timestampUtc ?? null,
        state: envelope.state || (stateMatch ? stateMatch[1] : 'UNKNOWN'),
        correlationId: envelope.correlationId ?? (corrMatch ? corrMatch[1] : null),
        provenance: {
          sourceFile: envelope.sourceFile ?? sourceMap.get(srcMatch?.[1]) ?? null,
          lineNumber: envelope.lineNumber ?? (srcMatch && srcMatch[2] !== 'n/a' ? Number(srcMatch[2]) : null),
          stepIndex: envelope.stepIndex ?? (srcMatch && srcMatch[3] !== 'n/a' ? Number(srcMatch[3]) : null),
        },
        limitations: Array.isArray(envelope.limitations) ? envelope.limitations : parsedLimitations,
        rawPayload: envelope.payload,
      });
      i = fence.nextIdx - 1;
      continue;
    }

    if (currentH2 === 'Evidências detalhadas' && currentH3 === 'Conteúdos integrais únicos' && /^#### c-\d+$/i.test(line.trim())) {
      const anchorId = line.slice(5).trim().toLowerCase();
      const metaLines = [];
      let cursor = i + 1;
      while (cursor < lines.length && lines[cursor].trim().startsWith('- ')) {
        metaLines.push(lines[cursor]);
        cursor += 1;
      }
      const metaText = metaLines.join('\n');
      const refMatch = metaText.match(/\*\*Ref:\*\*\s+`([^`]+)`/);
      const kindMatch = metaText.match(/\*\*Tipo:\*\*\s+`([^`]+)`/);
      const storageMatch = metaText.match(/\*\*Armazenamento:\*\*\s+`([^`]+)`/);
      const bytesMatch = metaText.match(/\*\*Bytes:\*\*\s+`(\d+)`/);
      const shaMatch = metaText.match(/\*\*SHA-256:\*\*\s+`([^`]+)`/);

      const ref = refMatch ? refMatch[1] : anchorId.toUpperCase();
      if (contentEntries.has(ref)) {
        errors.push(`DUPLICATE_CONTENT_REF:${ref}`);
      }

      const fence = readNextFence(lines, cursor);
      if (!fence) {
        errors.push(`MISSING_CONTENT_FENCE:${ref}`);
        continue;
      }

      const kind = kindMatch ? kindMatch[1] : 'text';
      const storageKind = storageMatch ? storageMatch[1] : 'text';
      const expectedBytes = bytesMatch ? Number(bytesMatch[1]) : null;
      const expectedSha = shaMatch ? shaMatch[1] : null;

      let value;
      let rawSerialized;
      if (storageKind === 'json') {
        try {
          value = JSON.parse(fence.text);
          rawSerialized = kind === 'text' ? String(value) : canonicalStringify(value);
        } catch {
          errors.push(`INVALID_CONTENT_JSON:${ref}`);
          i = fence.nextIdx - 1;
          continue;
        }
      } else {
        value = fence.text;
        rawSerialized = fence.text;
      }

      const actualBytes = Buffer.byteLength(rawSerialized, 'utf8');
      const actualSha = sha256Hex(rawSerialized);
      if (expectedBytes !== null && actualBytes !== expectedBytes) {
        errors.push(`CONTENT_BYTES_MISMATCH:${ref}`);
      }
      if (expectedSha && actualSha !== expectedSha) {
        errors.push(`CONTENT_HASH_MISMATCH:${ref}`);
      }

      const referencedEventIds = [];
      const refLinkRe = /\[`[^`]+`\]\(#ev-([a-zA-Z0-9._-]+)\)/g;
      let lm;
      while ((lm = refLinkRe.exec(metaText)) !== null) {
        referencedEventIds.push(lm[1]);
      }

      contentEntries.set(ref, {
        ref,
        anchorId,
        kind,
        storageKind,
        bytesUtf8: actualBytes,
        sha256: actualSha,
        value,
        referencedEventIds,
      });
      i = fence.nextIdx - 1;
    }
  }

  if (activeInlineId !== null) {
    errors.push(`UNCLOSED_INLINE_BLOCK:${activeInlineId}`);
  }

  const usedContentRefs = new Set();

  function resolveValue(val, eventId, visitedRefs) {
    if (val === null || typeof val !== 'object') return val;
    if (Array.isArray(val)) return val.map((item) => resolveValue(item, eventId, visitedRefs));

    if (typeof val.$ehContentRef === 'string') {
      const ref = val.$ehContentRef;
      if (visitedRefs.has(ref)) {
        errors.push(`CIRCULAR_CONTENT_REF:${ref}`);
        return val;
      }
      const entry = contentEntries.get(ref);
      if (!entry) {
        errors.push(`BROKEN_CONTENT_REF:${ref}`);
        return val;
      }
      if (val.sha256 && val.sha256 !== entry.sha256) {
        errors.push(`CONTENT_REF_HASH_MISMATCH:${ref}`);
      }
      if (entry.referencedEventIds.length > 0 && !entry.referencedEventIds.includes(eventId)) {
        errors.push(`EVENT_CONTENT_BACKREF_MISMATCH:${eventId}->${ref}`);
      }
      usedContentRefs.add(ref);
      const nextVisited = new Set(visitedRefs);
      nextVisited.add(ref);
      return resolveValue(entry.value, eventId, nextVisited);
    }

    if (typeof val.$ehInlineRef === 'string') {
      const targetEvId = val.$ehInlineRef;
      if (!inlineBlocks.has(targetEvId)) {
        errors.push(`BROKEN_INLINE_REF:${targetEvId}`);
        return val;
      }
      const inlineText = inlineBlocks.get(targetEvId);
      const rebuilt = reconstructFromEmbeddedMarkdown(inlineText, val);
      if (val.sha256 && sha256Hex(rebuilt) !== val.sha256) {
        errors.push(`INLINE_CONTENT_HASH_MISMATCH:${targetEvId}`);
      }
      return rebuilt;
    }

    const out = {};
    for (const [k, v] of Object.entries(val)) {
      out[k] = resolveValue(v, eventId, visitedRefs);
    }
    return out;
  }

  const events = eventEnvelopes.map((env) => {
    const payload = resolveValue(env.rawPayload, env.eventId, new Set());
    const { rawPayload, sessionRef, ...rest } = env;
    return {
      ...rest,
      payload,
    };
  });

  // Verifica referências declaradas nas entradas do Content Store que não existem nos eventos.
  const eventIdSet = new Set(events.map((e) => e.eventId));
  for (const [ref, entry] of contentEntries.entries()) {
    for (const evId of entry.referencedEventIds) {
      if (!eventIdSet.has(evId)) {
        errors.push(`BROKEN_CONTENT_BACKREF:${ref}->${evId}`);
      }
    }
    if (!usedContentRefs.has(ref)) {
      errors.push(`UNREFERENCED_CONTENT_ENTRY:${ref}`);
    }
  }

  return {
    ok: errors.length === 0,
    errors,
    events,
    contentEntries,
    inlineBlocks,
    sessionMap,
    sourceMap,
  };
}

/**
 * Verifica equivalência canônica completa (round-trip) entre os eventos originais
 * sanitizados e os eventos reconstruídos do documento Markdown v2.1.
 *
 * @param {Array<object>} originalEvents
 * @param {string} markdown
 * @returns {{ ok: boolean, errors: string[], reconstructedCount: number }}
 */
export function verifyCanonicalRoundTrip(originalEvents, markdown) {
  const recon = reconstructCanonicalFromMarkdown(markdown);
  const errors = [...recon.errors];
  const origList = Array.isArray(originalEvents) ? originalEvents : [];

  const reconById = new Map();
  for (const ev of recon.events) {
    if (reconById.has(ev.eventId)) {
      errors.push(`DUPLICATE_RECONSTRUCTED_EVENT:${ev.eventId}`);
    } else {
      reconById.set(ev.eventId, ev);
    }
  }

  const origIds = new Set();
  for (const orig of origList) {
    origIds.add(orig.eventId);
    const rec = reconById.get(orig.eventId);
    if (!rec) {
      errors.push(`MISSING_RECONSTRUCTED_EVENT:${orig.eventId}`);
      continue;
    }

    if (rec.canonicalType !== orig.canonicalType) {
      errors.push(`EVENT_TYPE_MISMATCH:${orig.eventId}`);
    }
    if ((rec.nativeType || rec.canonicalType) !== (orig.nativeType || orig.canonicalType)) {
      errors.push(`EVENT_NATIVE_TYPE_MISMATCH:${orig.eventId}`);
    }
    if (rec.category !== orig.category) {
      errors.push(`EVENT_CATEGORY_MISMATCH:${orig.eventId}`);
    }
    if (rec.sessionId !== orig.sessionId) {
      errors.push(`EVENT_SESSION_MISMATCH:${orig.eventId}`);
    }
    if ((rec.turn ?? null) !== (orig.turn ?? null)) {
      errors.push(`EVENT_TURN_MISMATCH:${orig.eventId}`);
    }
    if ((rec.timestamp ?? null) !== (orig.timestamp ?? null)) {
      errors.push(`EVENT_TIMESTAMP_MISMATCH:${orig.eventId}`);
    }
    if ((rec.consolidatedOrder ?? null) !== (orig.consolidatedOrder ?? null)) {
      errors.push(`EVENT_ORDER_MISMATCH:${orig.eventId}`);
    }
    if ((rec.observedOrder ?? null) !== (orig.observedOrder ?? null)) {
      errors.push(`EVENT_OBSERVED_ORDER_MISMATCH:${orig.eventId}`);
    }
    if ((rec.state || 'UNKNOWN') !== (orig.state || 'UNKNOWN')) {
      errors.push(`EVENT_STATE_MISMATCH:${orig.eventId}`);
    }
    if ((rec.correlationId || null) !== (orig.correlationId || null)) {
      errors.push(`EVENT_CORRELATION_MISMATCH:${orig.eventId}`);
    }
    if ((rec.provenance?.lineNumber ?? null) !== (orig.provenance?.lineNumber ?? null)) {
      errors.push(`EVENT_PROVENANCE_LINE_MISMATCH:${orig.eventId}`);
    }
    if ((rec.provenance?.stepIndex ?? null) !== (orig.provenance?.stepIndex ?? null)) {
      errors.push(`EVENT_PROVENANCE_STEP_MISMATCH:${orig.eventId}`);
    }
    if ((rec.provenance?.sourceFile ?? null) !== (orig.provenance?.sourceFile ?? null)) {
      errors.push(`EVENT_PROVENANCE_SOURCE_MISMATCH:${orig.eventId}`);
    }
    const origLimitations = Array.isArray(orig.limitations) ? orig.limitations : [];
    const recLimitations = Array.isArray(rec.limitations) ? rec.limitations : [];
    if (canonicalStringify(recLimitations) !== canonicalStringify(origLimitations)) {
      errors.push(`EVENT_LIMITATIONS_MISMATCH:${orig.eventId}`);
    }
    if (canonicalStringify(rec.payload) !== canonicalStringify(orig.payload)) {
      errors.push(`EVENT_PAYLOAD_MISMATCH:${orig.eventId}`);
    }
  }

  for (const recId of reconById.keys()) {
    if (!origIds.has(recId)) {
      errors.push(`UNEXPECTED_RECONSTRUCTED_EVENT:${recId}`);
    }
  }

  return {
    ok: errors.length === 0,
    errors,
    reconstructedCount: recon.events.length,
  };
}
