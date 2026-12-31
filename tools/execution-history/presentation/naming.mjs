/**
 * @fileoverview Resolução determinística de títulos, extração de envelopes humanos e normalização de nomenclatura v2.0.
 *
 * Responsabilidade:
 * Separar a identidade canônica da conversa da sua identidade de apresentação,
 * extraindo solicitações humanas limpas de envelopes XML do provedor, aplicando
 * precedência determinística de títulos e produzindo slugs e nomes de arquivo
 * seguros no padrão `{data}_{horario}_{projeto}_{titulo}_{id}.md`.
 *
 * Fundamento (§22–§26):
 * - Nenhuma chamada a LLM é usada para gerar títulos ou slugs.
 * - Dados sensíveis ou padrões de path traversal são bloqueados/sanitizados antes
 *   de compor qualquer nome de arquivo.
 * - Nomes reservados de sistemas de arquivos (`CON`, `NUL`, `COM1`, etc.) são evitados.
 *
 * @see ../processing/sanitizer.mjs
 * @see ../storage/structure.mjs
 */

import { sanitizeString } from '../processing/sanitizer.mjs';

export const NAMING_VERSION = '2.0';
export const DEFAULT_TITLE_SLUG_MAX_LEN = 60;
export const FALLBACK_TITLE = 'Conversa sem título';
export const FALLBACK_SLUG = 'conversa-sem-titulo';

export const TITLE_SOURCES = Object.freeze({
  USER_DEFINED: 'USER_DEFINED',
  PROVIDER_TITLE: 'PROVIDER_TITLE',
  FIRST_USER_REQUEST: 'FIRST_USER_REQUEST',
  FALLBACK: 'FALLBACK',
});

const RESERVED_FS_NAMES = new Set([
  'con',
  'prn',
  'aux',
  'nul',
  'com1',
  'com2',
  'com3',
  'com4',
  'com5',
  'com6',
  'com7',
  'com8',
  'com9',
  'lpt1',
  'lpt2',
  'lpt3',
  'lpt4',
  'lpt5',
  'lpt6',
  'lpt7',
  'lpt8',
  'lpt9',
]);

const KNOWN_METADATA_TAGS = [
  'ADDITIONAL_METADATA',
  'USER_SETTINGS_CHANGE',
  'SYSTEM_MESSAGE',
];

/**
 * Extrai a mensagem humana principal separando envelopes estruturados do provedor.
 *
 * Precondições: `rawContent` é string ou conversível para string.
 * Pós-condições: não altera dados originais em disco; preserva blocos removidos em `metadataBlocks`.
 *
 * @param {string} rawContent Conteúdo bruto do evento `USER_INPUT`.
 * @returns {{ message: string, metadataBlocks: Array<{ tag: string, content: string }>, hasEnvelope: boolean }}
 */
export function extractHumanMessageText(rawContent) {
  const text = String(rawContent ?? '');
  const metadataBlocks = [];
  let hasEnvelope = false;

  for (const tag of KNOWN_METADATA_TAGS) {
    const re = new RegExp(`<${tag}>([\\s\\S]*?)<\\/${tag}>`, 'gi');
    let match;
    while ((match = re.exec(text)) !== null) {
      hasEnvelope = true;
      metadataBlocks.push({ tag, content: match[1].trim() });
    }
  }

  const userReqMatch = text.match(/<USER_REQUEST>([\s\S]*?)<\/USER_REQUEST>/i);
  if (userReqMatch) {
    hasEnvelope = true;
    return {
      message: userReqMatch[1].trim(),
      metadataBlocks,
      hasEnvelope,
    };
  }

  let cleaned = text;
  for (const tag of KNOWN_METADATA_TAGS) {
    const re = new RegExp(`<${tag}>[\\s\\S]*?<\\/${tag}>`, 'gi');
    cleaned = cleaned.replace(re, '');
  }

  return {
    message: cleaned.trim(),
    metadataBlocks,
    hasEnvelope,
  };
}

/**
 * Normaliza e sanitiza um texto livre para uso seguro como slug em nomes de arquivo.
 *
 * Invariantes:
 * - Saída contém apenas `[a-z0-9-]`, sem hífens duplicados ou nas extremidades.
 * - Nunca retorna nomes reservados de sistema ou sequências de path traversal.
 *
 * @param {string} rawText Texto candidato ao slug.
 * @param {{ maxLength?: number, fallback?: string }} [options]
 * @returns {string}
 */
export function sanitizeSlug(rawText, options = {}) {
  const maxLength = options.maxLength ?? DEFAULT_TITLE_SLUG_MAX_LEN;
  const fallback = options.fallback ?? FALLBACK_SLUG;
  const input = String(rawText ?? '');

  if (!input.trim() || input.includes('\0') || /(?:^|[\\/])\.\.(?:[\\/]|$)/.test(input)) {
    return fallback;
  }

  const san = sanitizeString(input, { profile: 'external' });
  let cleaned = san.sanitized
    .replace(/\[REDACTED:[A-Z0-9_]+\]/g, ' ')
    .replace(/<REDACTED_HOME>/g, ' ')
    .trim();

  if (san.redactionCount > 0 && cleaned.length < 3) {
    return fallback;
  }

  let slug = cleaned
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '');

  if (!slug) {
    return fallback;
  }

  if (slug.length > maxLength) {
    const sliced = slug.slice(0, maxLength);
    const lastDash = sliced.lastIndexOf('-');
    if (lastDash >= Math.floor(maxLength * 0.5)) {
      slug = sliced.slice(0, lastDash);
    } else {
      slug = sliced;
    }
    slug = slug.replace(/-+$/g, '');
  }

  if (!slug || RESERVED_FS_NAMES.has(slug)) {
    return fallback;
  }

  return slug;
}

function extractFirstMeaningfulLine(text) {
  const lines = String(text ?? '').split(/\r?\n/);
  for (const line of lines) {
    const stripped = line
      .trim()
      .replace(/^#{1,6}\s+/, '')
      .replace(/^>\s+/, '')
      .replace(/^[-*+]\s+/, '')
      .trim();
    if (stripped.length > 0) {
      return stripped;
    }
  }
  return '';
}

const DEFAULT_DISPLAY_TITLE_MAX_LEN = 80;

function isBootstrapOrControlPrompt(message) {
  const text = String(message ?? '').trim();
  if (!text) return true;
  if (
    /^voc[eê]\s+est[aá]\s+em\s+uma\s+sess[aã]o\b/i.test(text) ||
    /Diretrizes operacionais obrigat[oó]rias:/i.test(text) ||
    text.includes('<!-- SESSION_BOOTSTRAP -->')
  ) {
    return true;
  }
  if (/^(?:\/|!)(?:corte|retomar|novase|compact|help|usage)(?:\s.*)?$/i.test(text) || text.includes('<!-- EH_CMD:')) {
    return true;
  }
  return false;
}

function sanitizeDisplayTitle(rawTitle) {
  const withoutBackticks = String(rawTitle ?? '')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/`/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!withoutBackticks) return { text: '', hadRedaction: false };
  const san = sanitizeString(withoutBackticks, { profile: 'external' });
  let text = san.sanitized.trim();
  if (text.length > DEFAULT_DISPLAY_TITLE_MAX_LEN) {
    const sliced = text.slice(0, DEFAULT_DISPLAY_TITLE_MAX_LEN - 1);
    const lastSpace = sliced.lastIndexOf(' ');
    const cut = lastSpace >= Math.floor(DEFAULT_DISPLAY_TITLE_MAX_LEN * 0.5)
      ? sliced.slice(0, lastSpace)
      : sliced;
    text = `${cut.trimEnd()}…`;
  }
  return { text, hadRedaction: san.redactionCount > 0 };
}

/**
 * Resolve o título de apresentação e o slug da conversa segundo precedência determinística.
 *
 * Precedência (§23):
 * 1. `USER_DEFINED`
 * 2. `PROVIDER_TITLE`
 * 3. `FIRST_USER_REQUEST`
 * 4. `FALLBACK`
 *
 * @param {{
 *   userDefinedTitle?: string|null,
 *   providerTitle?: string|null,
 *   events?: any[],
 *   rootSessionId?: string|null
 * }} params
 * @returns {{ originalTitle: string|null, title: string, titleSource: string, slug: string }}
 */
export function resolveConversationTitle({
  userDefinedTitle = null,
  providerTitle = null,
  events = [],
  rootSessionId = null,
} = {}) {
  const tryCandidate = (raw, source) => {
    const str = typeof raw === 'string' ? raw.trim() : '';
    if (!str) return null;
    const { text, hadRedaction } = sanitizeDisplayTitle(str);
    if (!text) return null;
    const slug = sanitizeSlug(text);
    if (hadRedaction && slug === FALLBACK_SLUG) {
      return null;
    }
    return {
      originalTitle: str,
      title: text,
      titleSource: source,
      slug,
    };
  };

  if (userDefinedTitle) {
    const res = tryCandidate(userDefinedTitle, TITLE_SOURCES.USER_DEFINED);
    if (res) return res;
  }

  if (providerTitle && providerTitle.trim() !== 'Sem título estruturado') {
    const res = tryCandidate(providerTitle, TITLE_SOURCES.PROVIDER_TITLE);
    if (res) return res;
  }

  const rootHumanEvents = events.filter(
    (ev) =>
      (ev.canonicalType === 'USER_INPUT' || ev.category === 'USER_REQUEST') &&
      (!rootSessionId || !ev.sessionId || ev.sessionId === rootSessionId),
  );
  const candidateEvents = rootHumanEvents.length > 0
    ? rootHumanEvents
    : events.filter((ev) => ev.canonicalType === 'USER_INPUT' || ev.category === 'USER_REQUEST');

  for (const humanEvent of candidateEvents) {
    const extracted = extractHumanMessageText(humanEvent.payload?.content ?? '');
    if (isBootstrapOrControlPrompt(extracted.message)) continue;
    const firstLine = extractFirstMeaningfulLine(extracted.message);
    const res = tryCandidate(firstLine, TITLE_SOURCES.FIRST_USER_REQUEST);
    if (res) return res;
  }

  return {
    originalTitle: null,
    title: FALLBACK_TITLE,
    titleSource: TITLE_SOURCES.FALLBACK,
    slug: FALLBACK_SLUG,
  };
}

/**
 * Monta o nome de arquivo canônico v2.0: `{data}_{horario}_{projeto}_{titulo}_{id}.md`.
 *
 * @param {{
 *   dateParts: { dateKey: string, timeKey?: string },
 *   projectIdentifier: string,
 *   titleSlug: string,
 *   shortId: string
 * }} params
 * @returns {string}
 */
export function buildCanonicalFileName({ dateParts, projectIdentifier, titleSlug, shortId }) {
  const dateKey = dateParts?.dateKey || 'unknown-date';
  const timeKey = dateParts?.timeKey || '00-00-00';
  const projectSlug = sanitizeSlug(projectIdentifier, { maxLength: 32, fallback: 'project' });
  const safeTitleSlug = sanitizeSlug(titleSlug, { maxLength: DEFAULT_TITLE_SLUG_MAX_LEN, fallback: FALLBACK_SLUG });
  const cleanId = String(shortId || 'unknown').replace(/[^a-zA-Z0-9._-]/g, '') || 'unknown';
  return `${dateKey}_${timeKey}_${projectSlug}_${safeTitleSlug}_${cleanId}.md`;
}
