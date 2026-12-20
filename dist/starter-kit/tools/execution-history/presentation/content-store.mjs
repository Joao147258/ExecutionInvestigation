/**
 * @fileoverview Armazenamento documental único de conteúdos e identidade determinística (v1.0).
 *
 * Responsabilidade:
 * Separar eventos (acontecimentos observáveis) de conteúdos (payloads textuais ou estruturados),
 * identificando conteúdos comprovadamente idênticos via SHA-256 + verificação exata de
 * equivalência e gerando referências documentais estáveis (`C001`, `C002`, ...) ou
 * referências inline reversíveis para mensagens humanas e respostas do agente.
 *
 * Pré-condições:
 * - Os eventos recebidos já passaram por normalização e sanitização obrigatória (`sanitizeValue`).
 * - A otimização atua apenas sobre conteúdos dentro de uma única conversa/projeto (sem deduplicação global).
 *
 * Pós-condições:
 * - Nenhum evento é removido, fundido ou alterado em sua identidade/proveniência.
 * - Todo conteúdo extraído é 100% recuperável via `$ehContentRef` ou `$ehInlineRef`.
 * - Colisões de hash (reais ou simuladas) nunca fundem conteúdos distintos.
 *
 * Propriedades relacionadas:
 * - EH-P04 (fidelidade e proveniência), EH-P05 (determinismo/idempotência),
 *   EH-P07 (sanitização preservada), EH-P11 (integridade verificável), EH-P12 (portabilidade).
 *
 * @see ./model.mjs
 * @see ./naming.mjs
 * @see ./markdown-safety.mjs
 * @see ../export/reconstructor.mjs
 */

import { canonicalStringify, sha256Hex } from '../storage/atomic.mjs';
import {
  reconstructFromEmbeddedMarkdown,
  sanitizeEmbeddedMarkdownWithMap,
} from './markdown-safety.mjs';
import { extractHumanMessageText } from './naming.mjs';

export const CONTENT_IDENTITY_VERSION = '1.0';
export const CONTENT_STORE_THRESHOLD_BYTES = 128;

const RECURSIVE_MARKERS = [
  '# Histórico de execução',
  '## Identificação da conversa',
  '## Evidências detalhadas',
  '## Cronologia por turnos',
  '## Metadados da conversa principal',
];

/**
 * Detecta deterministicamente se um texto corresponde a um histórico produzido pelo
 * próprio Execution History e extrai metadados disponíveis sem depender de fontes externas.
 *
 * @param {string} text
 * @param {{ targetPath?: string|null, startLine?: number|null, endLine?: number|null }} [context]
 * @returns {{
 *   isRecursive: boolean,
 *   matchedMarkers: string[],
 *   referencedConversationId: string|null,
 *   referencedFormatVersion: string|null,
 *   referencedContentHash: string|null,
 *   consultedPath: string|null,
 *   lineRange: string|null
 * }}
 */
export function detectRecursiveHistoryContent(text, context = {}) {
  const str = String(text ?? '');
  const matchedMarkers = RECURSIVE_MARKERS.filter((m) => str.includes(m));
  if (matchedMarkers.length === 0) {
    return {
      isRecursive: false,
      matchedMarkers: [],
      referencedConversationId: null,
      referencedFormatVersion: null,
      referencedContentHash: null,
      consultedPath: context.targetPath || null,
      lineRange: null,
    };
  }

  const convMatch = str.match(/Conversa raiz \(ID completo\):\*\*\s*`([a-zA-Z0-9._-]+)`/);
  const verMatch = str.match(/Versão do formato documental:\*\*\s*`([^`]+)`/);
  const hashMatch = str.match(/Hash determinístico do conteúdo:\*\*\s*`([a-f0-9]{16,128})`/);
  const lineRange =
    context.startLine || context.endLine
      ? `${context.startLine ?? 1}-${context.endLine ?? 'end'}`
      : null;

  return {
    isRecursive: true,
    matchedMarkers,
    referencedConversationId: convMatch ? convMatch[1] : null,
    referencedFormatVersion: verMatch ? verMatch[1] : null,
    referencedContentHash: hashMatch ? hashMatch[1] : null,
    consultedPath: context.targetPath || null,
    lineRange,
  };
}

/**
 * Calcula a identidade determinística de uma unidade de conteúdo.
 *
 * @param {{ value: unknown, kind?: 'text'|'json', hashFn?: (input: string) => string }} params
 * @returns {{
 *   kind: 'text'|'json',
 *   storageKind: 'text'|'json',
 *   rawSerialized: string,
 *   bytesUtf8: number,
 *   sha256: string,
 *   identityKey: string
 * }}
 */
export function computeContentIdentity({ value, kind, hashFn = sha256Hex }) {
  const resolvedKind = kind || (typeof value === 'string' ? 'text' : 'json');
  const rawSerialized = resolvedKind === 'text' ? String(value) : canonicalStringify(value);
  const bytesUtf8 = Buffer.byteLength(rawSerialized, 'utf8');
  const sha256 = hashFn(rawSerialized);
  const storageKind =
    resolvedKind === 'text' && !rawSerialized.includes('\r') && !rawSerialized.includes('\0')
      ? 'text'
      : 'json';

  return {
    kind: resolvedKind,
    storageKind,
    rawSerialized,
    bytesUtf8,
    sha256,
    identityKey: `${resolvedKind}:sha256:${sha256}`,
  };
}

function extractContentSlots(ev) {
  const p = ev?.payload;
  if (!p || typeof p !== 'object') return [];

  const slots = [];
  const t = ev.canonicalType;
  const toolName = p.toolName || '';
  const args = p.args && typeof p.args === 'object' ? p.args : null;

  if (
    t === 'USER_INPUT' ||
    ev.category === 'USER_REQUEST' ||
    t === 'AGENT_RESPONSE' ||
    ev.category === 'AGENT_MESSAGE'
  ) {
    if (p.content !== undefined) {
      slots.push({
        slotPath: 'content',
        kind: typeof p.content === 'string' ? 'text' : 'json',
        value: p.content,
        isHumanOrAgentMessage: true,
        isHumanRequest: t === 'USER_INPUT' || ev.category === 'USER_REQUEST',
      });
    }
    return slots;
  }

  if (
    t === 'TOOL_RESULT' ||
    t === 'COMMAND_OUTPUT' ||
    t === 'FILE_CHANGE_OBSERVED' ||
    p.content !== undefined
  ) {
    if (p.content !== undefined) {
      slots.push({
        slotPath: 'content',
        kind: typeof p.content === 'string' ? 'text' : 'json',
        value: p.content,
      });
    }
  }

  if (args) {
    if (args.CommandLine !== undefined) {
      slots.push({
        slotPath: 'args.CommandLine',
        kind: typeof args.CommandLine === 'string' ? 'text' : 'json',
        value: args.CommandLine,
        lang: 'bash',
      });
    }
    if (args.Content !== undefined) {
      slots.push({
        slotPath: 'args.Content',
        kind: typeof args.Content === 'string' ? 'text' : 'json',
        value: args.Content,
      });
    }
    if (args.Target !== undefined) {
      slots.push({
        slotPath: 'args.Target',
        kind: typeof args.Target === 'string' ? 'text' : 'json',
        value: args.Target,
      });
    }
    if (args.Replacement !== undefined) {
      slots.push({
        slotPath: 'args.Replacement',
        kind: typeof args.Replacement === 'string' ? 'text' : 'json',
        value: args.Replacement,
      });
    }
    if (args.Edits !== undefined) {
      slots.push({
        slotPath: 'args.Edits',
        kind: 'json',
        value: args.Edits,
      });
    }
  }

  if (t === 'INTERNAL_MESSAGE' && p.thinking !== undefined) {
    slots.push({
      slotPath: 'thinking',
      kind: typeof p.thinking === 'string' ? 'text' : 'json',
      value: p.thinking,
    });
  }

  if (t === 'UNKNOWN' && p.raw !== undefined) {
    slots.push({
      slotPath: 'raw',
      kind: typeof p.raw === 'string' ? 'text' : 'json',
      value: p.raw,
    });
  }

  // Caso genérico para ferramentas com argumentos grandes não cobertos acima.
  if (slots.length === 0 && toolName && args && Object.keys(args).length > 0) {
    slots.push({
      slotPath: 'args',
      kind: 'json',
      value: args,
    });
  }

  return slots;
}

function setNestedSlot(obj, slotPath, replacement) {
  const parts = slotPath.split('.');
  if (parts.length === 1) {
    obj[parts[0]] = replacement;
  } else if (parts.length === 2) {
    obj[parts[0]] = { ...obj[parts[0]], [parts[1]]: replacement };
  }
}

function checkInlineReversible(ev, rawContent, hashFn) {
  if (typeof rawContent !== 'string') return { eligible: false };
  if (rawContent.includes('\r') || rawContent.includes('\0')) return { eligible: false };

  let prefix = '';
  let body = rawContent;
  const isHuman = ev.canonicalType === 'USER_INPUT' || ev.category === 'USER_REQUEST';

  if (isHuman) {
    const idxStart = rawContent.indexOf('<USER_REQUEST>');
    const idxEnd = rawContent.indexOf('</USER_REQUEST>');
    if (idxStart !== -1 && idxEnd !== -1 && idxEnd > idxStart) {
      const innerStart = idxStart + '<USER_REQUEST>'.length;
      const innerRaw = rawContent.slice(innerStart, idxEnd);
      const trimmed = innerRaw.trim();
      const leadLen = innerRaw.indexOf(trimmed);
      if (trimmed.length === 0 || leadLen === -1) return { eligible: false };
      prefix = rawContent.slice(0, innerStart + leadLen);
      body = trimmed;
      const suffix = rawContent.slice(innerStart + leadLen + trimmed.length);
      const san = sanitizeEmbeddedMarkdownWithMap(body);
      if (san.hasIrreversibleTransform) return { eligible: false };
      const rebuilt = reconstructFromEmbeddedMarkdown(san.sanitized, {
        demotedHeadings: san.demotedHeadings,
        prefix,
        suffix,
      });
      if (rebuilt !== rawContent) return { eligible: false };
      return {
        eligible: true,
        sanitizedBody: san.sanitized,
        inlineRef: {
          $ehInlineRef: ev.eventId,
          sha256: hashFn(rawContent),
          bytes: Buffer.byteLength(rawContent, 'utf8'),
          demotedHeadings: san.demotedHeadings,
          prefix,
          suffix,
        },
      };
    }

    const extracted = extractHumanMessageText(rawContent);
    if (extracted.metadataBlocks.length > 0 || !extracted.message) {
      return { eligible: false };
    }
    const leadLen = rawContent.indexOf(extracted.message);
    if (leadLen === -1) return { eligible: false };
    prefix = rawContent.slice(0, leadLen);
    body = extracted.message;
    const suffix = rawContent.slice(leadLen + extracted.message.length);
    const san = sanitizeEmbeddedMarkdownWithMap(body);
    if (san.hasIrreversibleTransform) return { eligible: false };
    const rebuilt = reconstructFromEmbeddedMarkdown(san.sanitized, {
      demotedHeadings: san.demotedHeadings,
      prefix,
      suffix,
    });
    if (rebuilt !== rawContent) return { eligible: false };
    return {
      eligible: true,
      sanitizedBody: san.sanitized,
      inlineRef: {
        $ehInlineRef: ev.eventId,
        sha256: hashFn(rawContent),
        bytes: Buffer.byteLength(rawContent, 'utf8'),
        demotedHeadings: san.demotedHeadings,
        prefix,
        suffix,
      },
    };
  }

  // AGENT_RESPONSE
  const san = sanitizeEmbeddedMarkdownWithMap(rawContent);
  if (san.hasIrreversibleTransform) return { eligible: false };
  const rebuilt = reconstructFromEmbeddedMarkdown(san.sanitized, {
    demotedHeadings: san.demotedHeadings,
    prefix: '',
    suffix: '',
  });
  if (rebuilt !== rawContent) return { eligible: false };
  return {
    eligible: true,
    sanitizedBody: san.sanitized,
    inlineRef: {
      $ehInlineRef: ev.eventId,
      sha256: hashFn(rawContent),
      bytes: Buffer.byteLength(rawContent, 'utf8'),
      demotedHeadings: san.demotedHeadings,
      prefix: '',
      suffix: '',
    },
  };
}

/**
 * Constrói o Content Store determinístico para os eventos sanitizados da conversa.
 *
 * @param {Array<object>} events Eventos consolidados e sanitizados.
 * @param {{
 *   thresholdBytes?: number,
 *   hashFn?: (input: string) => string,
 *   displayPathResolver?: (rawPath: string|null|undefined) => string|null
 * }} [options]
 */
export function buildContentStore(events, options = {}) {
  const thresholdBytes = options.thresholdBytes ?? CONTENT_STORE_THRESHOLD_BYTES;
  const hashFn = options.hashFn || sha256Hex;
  const list = Array.isArray(events) ? events : [];

  const unitsByKey = new Map();
  const unitList = [];
  const limitations = [];
  const eventSlotBindings = new Map(); // eventId -> Array<{ slot, unit }>

  let totalContentSlots = 0;
  let collisionsDetectedCount = 0;
  let rawBytesBeforeDedup = 0;

  // Passagem 1: Registrar todas as unidades de conteúdo e verificar equivalência exata.
  for (const ev of list) {
    const slots = extractContentSlots(ev);
    const bindings = [];

    for (const slot of slots) {
      totalContentSlots += 1;
      const ident = computeContentIdentity({
        value: slot.value,
        kind: slot.kind,
        hashFn,
      });
      rawBytesBeforeDedup += ident.bytesUtf8;

      let unit = unitsByKey.get(ident.identityKey);
      let disambiguatedKey = ident.identityKey;

      if (unit && unit.rawSerialized !== ident.rawSerialized) {
        collisionsDetectedCount += 1;
        limitations.push(`CONTENT_HASH_COLLISION_DETECTED:${ident.identityKey}`);
        let suffixIdx = 1;
        while (true) {
          const candidateKey = `${ident.identityKey}#col-${suffixIdx}`;
          const existingCandidate = unitsByKey.get(candidateKey);
          if (!existingCandidate) {
            disambiguatedKey = candidateKey;
            unit = null;
            break;
          }
          if (existingCandidate.rawSerialized === ident.rawSerialized) {
            disambiguatedKey = candidateKey;
            unit = existingCandidate;
            break;
          }
          suffixIdx += 1;
        }
      }

      if (!unit) {
        const args = ev.payload?.args || {};
        const targetPathRaw = args.Path || args.TargetFile || args.File || null;
        const consultedPath = options.displayPathResolver
          ? options.displayPathResolver(targetPathRaw)
          : targetPathRaw;
        const recursive =
          ident.kind === 'text'
            ? detectRecursiveHistoryContent(ident.rawSerialized, {
                targetPath: consultedPath,
                startLine: args.StartLine,
                endLine: args.EndLine,
              })
            : { isRecursive: false, matchedMarkers: [] };

        unit = {
          unitKey: disambiguatedKey,
          ...ident,
          value: slot.value,
          lang: slot.lang || (ident.storageKind === 'json' ? 'json' : 'text'),
          recursive,
          eventIds: [],
          occurrences: [],
          isHumanOrAgentMessage: Boolean(slot.isHumanOrAgentMessage),
        };
        unitsByKey.set(disambiguatedKey, unit);
        unitList.push(unit);
      }

      unit.eventIds.push(ev.eventId);
      unit.occurrences.push({
        eventId: ev.eventId,
        slotPath: slot.slotPath,
        canonicalType: ev.canonicalType,
      });
      bindings.push({ slot, unit });
    }

    eventSlotBindings.set(ev.eventId, bindings);
  }

  // Passagem 2: Decidir estratégia de armazenamento por unidade e gerar C001..Cxxx.
  const entries = [];
  const entriesByRef = new Map();
  const unitToRef = new Map();
  const inlineSafeByEventId = new Map();
  const compactPayloadByEventId = new Map();
  const eventContentRefs = new Map();

  let inlineReversibleCount = 0;
  let inlineSmallCount = 0;
  let totalReferences = 0;
  let deduplicatedReferencesCount = 0;
  let recursiveContentsCount = 0;
  let uniqueBytesAfterDedup = 0;

  for (const unit of unitList) {
    uniqueBytesAfterDedup += unit.bytesUtf8;
    if (unit.recursive?.isRecursive) {
      recursiveContentsCount += 1;
    }
  }

  for (const ev of list) {
    const bindings = eventSlotBindings.get(ev.eventId) || [];
    const compactPayload = ev.payload ? { ...ev.payload } : {};
    const refsForEvent = [];

    for (const { slot, unit } of bindings) {
      const isShared = unit.eventIds.length >= 2;

      if (slot.isHumanOrAgentMessage && !isShared) {
        const inlineCheck = checkInlineReversible(ev, slot.value, hashFn);
        if (inlineCheck.eligible) {
          setNestedSlot(compactPayload, slot.slotPath, inlineCheck.inlineRef);
          inlineSafeByEventId.set(ev.eventId, {
            sanitizedBody: inlineCheck.sanitizedBody,
            sha256: inlineCheck.inlineRef.sha256,
            bytes: inlineCheck.inlineRef.bytes,
          });
          inlineReversibleCount += 1;
          continue;
        }
      }

      const shouldExternalize =
        isShared ||
        unit.bytesUtf8 >= thresholdBytes ||
        unit.recursive?.isRecursive ||
        slot.isHumanOrAgentMessage;

      if (!shouldExternalize) {
        inlineSmallCount += 1;
        continue;
      }

      let ref = unitToRef.get(unit.unitKey);
      if (!ref) {
        ref = `C${String(entries.length + 1).padStart(3, '0')}`;
        unitToRef.set(unit.unitKey, ref);
        const entry = {
          ref,
          anchorId: `c-${ref.slice(1).toLowerCase()}`,
          kind: unit.kind,
          storageKind: unit.storageKind,
          lang: unit.lang,
          bytesUtf8: unit.bytesUtf8,
          sha256: unit.sha256,
          encoding: 'utf-8',
          rawSerialized: unit.rawSerialized,
          value: unit.value,
          recursive: unit.recursive,
          referencedBy: unit.occurrences.map((o) => ({
            eventId: o.eventId,
            slotPath: o.slotPath,
            canonicalType: o.canonicalType,
          })),
          eventIds: [...new Set(unit.eventIds)],
          referenceCount: unit.occurrences.length,
        };
        entries.push(entry);
        entriesByRef.set(ref, entry);
      }

      totalReferences += 1;
      setNestedSlot(compactPayload, slot.slotPath, {
        $ehContentRef: ref,
      });
      refsForEvent.push({
        ref,
        anchorId: ref.toLowerCase(),
        slotPath: slot.slotPath,
        bytesUtf8: unit.bytesUtf8,
        sha256: unit.sha256,
        referenceCount: unit.occurrences.length,
      });
    }

    compactPayloadByEventId.set(ev.eventId, compactPayload);
    eventContentRefs.set(ev.eventId, refsForEvent);
  }

  for (const entry of entries) {
    if (entry.referenceCount > 1) {
      deduplicatedReferencesCount += entry.referenceCount - 1;
    }
  }

  return {
    identityVersion: CONTENT_IDENTITY_VERSION,
    thresholdBytes,
    entries,
    entriesByRef,
    inlineSafeByEventId,
    compactPayloadByEventId,
    eventContentRefs,
    limitations: [...new Set(limitations)],
    stats: {
      totalContentSlots,
      uniqueContentUnits: unitList.length,
      externalizedEntriesCount: entries.length,
      inlineReversibleCount,
      inlineSmallCount,
      totalReferences,
      deduplicatedReferencesCount,
      recursiveContentsCount,
      collisionsDetectedCount,
      rawBytesBeforeDedup,
      uniqueBytesAfterDedup,
    },
  };
}
