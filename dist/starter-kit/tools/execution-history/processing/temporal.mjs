/**
 * @fileoverview Formatação e resolução temporal determinística com suporte nativo IANA.
 *
 * Responsabilidade:
 * Converter timestamps UTC/epoch observados nas fontes do provedor para o fuso
 * horário configurado do projeto (padrão `America/Sao_Paulo`), preservando o
 * instante original e o offset local real.
 *
 * Fundamento:
 * Subtrair horas fixas manualmente quebra sob mudanças de fuso ou horário de verão.
 * Além disso, a data do caminho canônico (`YYYY/MM/DD`) deve refletir a data local
 * de início da conversa, nunca a data de exportação quando o início é conhecido.
 *
 * Invariantes:
 * - Timestamps inválidos ou ausentes nunca são substituídos silenciosamente por `now()`.
 * - Datas locais incluem o offset real calculado por `Intl.DateTimeFormat`.
 *
 * @see ../../specs/ASYNC-TASKS.md
 */

/**
 * Converte timestamp ISO-8601 ou epoch em milissegundos para `Date` válido.
 *
 * @param {string|number|null|undefined} value
 * @returns {Date|null}
 */
export function parseTimestamp(value) {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return null;
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return null;
    const d = new Date(trimmed);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  return null;
}

/**
 * Formata um instante no fuso horário IANA especificado, retornando componentes
 * de data local e string ISO-8601 com offset real (`YYYY-MM-DDTHH:mm:ss±HH:MM`).
 *
 * @param {string|number|null|undefined} timestampInput Instante original.
 * @param {string} [timeZone='America/Sao_Paulo'] Identificador IANA.
 * @returns {{
 *   valid: boolean,
 *   original: string|number|null,
 *   utcIso: string|null,
 *   localIso: string|null,
 *   year: string|null,
 *   month: string|null,
 *   day: string|null,
 *   dateKey: string|null
 * }}
 */
export function formatLocalTimestamp(timestampInput, timeZone = 'America/Sao_Paulo') {
  const date = parseTimestamp(timestampInput);
  if (!date) {
    return {
      valid: false,
      original: timestampInput ?? null,
      utcIso: null,
      localIso: null,
      year: null,
      month: null,
      day: null,
      hour: null,
      minute: null,
      second: null,
      dateKey: null,
      timeKey: null,
      displayTime: null,
      displayDateTime: null,
    };
  }

  const partsFmt = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });

  const parts = {};
  for (const p of partsFmt.formatToParts(date)) {
    if (p.type !== 'literal') parts[p.type] = p.value;
  }
  const hour = parts.hour === '24' ? '00' : parts.hour;

  // Calcula offset real comparando a representação local (tratada como UTC) com o UTC real.
  const localAsUtcMs = Date.UTC(
    Number(parts.year),
    Number(parts.month) - 1,
    Number(parts.day),
    Number(hour),
    Number(parts.minute),
    Number(parts.second),
  );
  const diffMin = Math.round((localAsUtcMs - Math.floor(date.getTime() / 1000) * 1000) / 60000);
  const sign = diffMin >= 0 ? '+' : '-';
  const absMin = Math.abs(diffMin);
  const offH = String(Math.floor(absMin / 60)).padStart(2, '0');
  const offM = String(absMin % 60).padStart(2, '0');
  const offset = `${sign}${offH}:${offM}`;

  const dateKey = `${parts.year}-${parts.month}-${parts.day}`;
  const timeKey = `${hour}-${parts.minute}-${parts.second}`;
  const displayTime = `${hour}:${parts.minute}:${parts.second}`;
  const displayDateTime = `${parts.day}/${parts.month}/${parts.year} ${hour}:${parts.minute}`;
  const localIso = `${dateKey}T${displayTime}${offset}`;

  return {
    valid: true,
    original: timestampInput ?? null,
    utcIso: date.toISOString(),
    localIso,
    year: parts.year,
    month: parts.month,
    day: parts.day,
    hour,
    minute: parts.minute,
    second: parts.second,
    dateKey,
    timeKey,
    displayTime,
    displayDateTime,
  };
}

/**
 * Resolve a data local estável usada no caminho canônico da conversa.
 *
 * Quando o timestamp de início não é observável nas fontes, retorna `unknown-date`
 * e registra limitação explícita em vez de simular a data de exportação como início.
 *
 * @param {string|number|null|undefined} startedAt
 * @param {string} [timeZone='America/Sao_Paulo']
 * @returns {{ year: string, month: string, day: string, dateKey: string, timeKey: string, known: boolean, localStartIso: string|null }}
 */
export function resolveCanonicalDateParts(startedAt, timeZone = 'America/Sao_Paulo') {
  const formatted = formatLocalTimestamp(startedAt, timeZone);
  if (!formatted.valid || !formatted.year || !formatted.month || !formatted.day || !formatted.dateKey) {
    return {
      year: 'unknown',
      month: '00',
      day: '00',
      dateKey: 'unknown-date',
      timeKey: '00-00-00',
      known: false,
      localStartIso: null,
    };
  }
  return {
    year: formatted.year,
    month: formatted.month,
    day: formatted.day,
    dateKey: formatted.dateKey,
    timeKey: formatted.timeKey || '00-00-00',
    known: true,
    localStartIso: formatted.localIso,
  };
}
