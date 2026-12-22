/**
 * @fileoverview Sanitização determinística de segredos e desidentificação de saídas.
 *
 * Responsabilidade:
 * Redigir credenciais, chaves privadas, tokens, cookies e parâmetros sensíveis em
 * eventos, metadados, referências e diagnósticos antes de qualquer persistência.
 *
 * Fundamento:
 * Registros históricos são dados não confiáveis e podem conter segredos expostos
 * por comandos, variáveis de ambiente ou erros. Caso o sanitizador falhe, a
 * exportação deve ser bloqueada (fail-closed) sem persistir dados brutos.
 *
 * Decisão crítica (correção de falso positivo):
 * Marcadores já redigidos no formato `[REDACTED:<RULE_ID>]` são removidos antes
 * da verificação semântica `containsUnredactedSecret`, evitando que o verificador
 * confunda `api_key=[REDACTED:SECRET_VALUE]` com um segredo não redigido.
 *
 * Limitações:
 * A sanitização reduz risco apenas para padrões conhecidos e reconhecíveis (chaves PEM,
 * tokens com prefixos conhecidos, credenciais em URIs suportadas, headers Cookie/Authorization
 * e pares chave=valor); não garante detecção universal de segredos nem autoriza publicação irrestrita.
 * Falso positivo residual conhecido: palavras ou identificadores comuns iniciados por `sk-` ou
 * `sk_` seguidos de 10+ caracteres alfanuméricos/hífens (ex.: `sk-something-long`) ainda são redigidos
 * pela regra `KNOWN_TOKEN_PREFIX`.
 *
 * @see ../../specs/EVIDENCE.md
 * @see ../../verification/GATES.md
 */

const REDACTED_PLACEHOLDER_RE = /\[REDACTED:[A-Z0-9_]+\]/;

const SECRET_RULES = [
  {
    id: 'PEM_PRIVATE_KEY',
    regex: /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/g,
    replace: '[REDACTED:PEM_PRIVATE_KEY]',
  },
  {
    id: 'AUTH_BEARER_BASIC',
    regex: /\b(Bearer|Basic)\s+(?!\[REDACTED:[A-Z0-9_]+\])[A-Za-z0-9._~+/=-]{8,}/gi,
    replace: '$1 [REDACTED:AUTH_TOKEN]',
  },
  {
    id: 'KNOWN_TOKEN_PREFIX',
    regex: /\b(?:ghp_|gho_|ghu_|ghs_|ghr_|github_pat_|sk[-_]|AIza|AKIA|npm_|xox[baprs]-)[-_A-Za-z0-9]{10,}\b/g,
    replace: '[REDACTED:SECRET_TOKEN]',
  },
  {
    id: 'URL_CREDENTIALS',
    regex: /((?:https?|postgres(?:ql)?|mysql|mariadb|mongodb(?:\+srv)?|rediss?|amqps?|s?ftp|mssql):\/\/)([^:\s/@]+):([^@\s/]+)@/gi,
    replace: '$1[REDACTED:USER]:[REDACTED:PASS]@',
  },
  {
    id: 'COOKIE_HEADER',
    regex: /\b(cookie|set-cookie)\b(\s*:\s*)([^\r\n;]+)/gi,
    replace: '$1$2[REDACTED:COOKIE_VALUE]',
  },
  {
    id: 'KEY_VALUE_SECRET',
    regex: /\b(password|passwd|secret|api_?key|access_?token|auth_?token|private_?key|client_?secret)\b(\s*[:=]\s*)(?:(["'])([^"'\r\n]*)\3|([^\s"',;}{]+))/gi,
    replace: '$1$2$3[REDACTED:SECRET_VALUE]$3',
  },
];

const EXTERNAL_HOME_RE = /(?:\/home\/[a-zA-Z0-9._-]+|\/Users\/[a-zA-Z0-9._-]+|C:\\Users\\[a-zA-Z0-9._-]+)/g;

/**
 * Sanitiza uma string conforme o perfil (`internal` ou `external`).
 *
 * @param {string} text Texto bruto potencialmente sensível.
 * @param {{ profile?: 'internal' | 'external' }} [options]
 * @returns {{ sanitized: string, redactionCount: number, ruleIds: string[] }}
 */
export function sanitizeString(text, options = {}) {
  const profile = options.profile || 'internal';
  let out = text;
  let redactionCount = 0;
  const ruleIds = new Set();

  for (const rule of SECRET_RULES) {
    rule.regex.lastIndex = 0;
    out = out.replace(rule.regex, (...args) => {
      const fullMatch = args[0];
      if (REDACTED_PLACEHOLDER_RE.test(fullMatch)) {
        REDACTED_PLACEHOLDER_RE.lastIndex = 0;
        return fullMatch;
      }
      REDACTED_PLACEHOLDER_RE.lastIndex = 0;
      redactionCount += 1;
      ruleIds.add(rule.id);
      return rule.replace.replace(/\$(\d)/g, (_, idx) => args[Number(idx)] ?? '');
    });
  }

  if (profile === 'external') {
    EXTERNAL_HOME_RE.lastIndex = 0;
    out = out.replace(EXTERNAL_HOME_RE, () => {
      redactionCount += 1;
      ruleIds.add('EXTERNAL_HOME_PATH');
      return '<REDACTED_HOME>';
    });
  }

  return { sanitized: out, redactionCount, ruleIds: [...ruleIds] };
}

/**
 * Sanitiza recursivamente qualquer estrutura JSON compatível com proteção contra ciclos.
 *
 * @param {unknown} input Valor a sanitizar.
 * @param {{ profile?: 'internal' | 'external' }} [options]
 * @returns {{ sanitized: any, redactionCount: number, ruleIds: string[] }}
 */
export function sanitizeValue(input, options = {}) {
  const seen = new WeakSet();
  let totalRedactions = 0;
  const allRules = new Set();

  function walk(val) {
    if (typeof val === 'string') {
      const res = sanitizeString(val, options);
      totalRedactions += res.redactionCount;
      for (const r of res.ruleIds) allRules.add(r);
      return res.sanitized;
    }
    if (val === null || typeof val !== 'object') {
      return val;
    }
    if (seen.has(val)) {
      return '[CIRCULAR_REF]';
    }
    seen.add(val);

    if (Array.isArray(val)) {
      return val.map((item) => walk(item));
    }
    const out = {};
    for (const [k, v] of Object.entries(val)) {
      out[k] = walk(v);
    }
    return out;
  }

  return {
    sanitized: walk(input),
    redactionCount: totalRedactions,
    ruleIds: [...allRules],
  };
}

/**
 * Sanitiza mensagens de erro/diagnóstico antes de gravar em logs locais.
 *
 * @param {unknown} errOrMsg Erro ou texto de diagnóstico.
 * @returns {string}
 */
export function sanitizeDiagnostic(errOrMsg) {
  const raw = errOrMsg instanceof Error ? errOrMsg.message : String(errOrMsg);
  return sanitizeString(raw, { profile: 'internal' }).sanitized;
}

/**
 * Verifica se um texto serializado ainda contém padrão de segredo não redigido.
 * Remove placeholders `[REDACTED:...]` antes do teste para evitar falsos positivos.
 *
 * @param {string} text Texto serializado a auditar.
 * @returns {boolean} `true` se houver possível segredo não redigido.
 */
export function containsUnredactedSecret(text) {
  const input = String(text ?? '');
  for (const rule of SECRET_RULES) {
    rule.regex.lastIndex = 0;
    let m;
    while ((m = rule.regex.exec(input)) !== null) {
      const tail = input.slice(m.index + m[0].length);
      if (
        !/\[REDACTED:[A-Z0-9_]+\]/.test(m[0]) &&
        !/^["'\\]*\[REDACTED:[A-Z0-9_]+\]/.test(tail)
      ) {
        return true;
      }
    }
  }
  return false;
}
