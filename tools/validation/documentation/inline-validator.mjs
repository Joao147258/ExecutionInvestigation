/**
 * @fileoverview Validador determinístico de documentação inline (`QG-INLINE`: `DOC-001`..`DOC-010`).
 *
 * Analisa módulos `.mjs`, `.js` e `.sh`, verificando `@fileoverview`, JSDoc em
 * exportações públicas, correspondência de `@param`/`@returns`, efeitos colaterais,
 * blocos vazios, placeholders proibidos e descrições duplicadas sem justificativa.
 */

import fs from 'node:fs';
import path from 'node:path';
import { buildValidationReport, isStrictPath, loadValidationPolicy } from '../contracts/policy.mjs';

const DEFAULT_IGNORE = new Set(['.git', 'node_modules', 'dist', '.local', 'records', 'coverage', 'tests']);
const SIDE_EFFECT_RE = /\b(?:writeFileSync|writeFileAtomic|rmSync|mkdirSync|renameSync|spawnSync|execFileSync|execSync)\b/;

function walkTargetFiles(root, exts, baseDir = root) {
  const out = [];
  if (!fs.existsSync(root)) return out;
  for (const entry of fs.readdirSync(root, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    if (DEFAULT_IGNORE.has(entry.name)) continue;
    const full = path.join(root, entry.name);
    if (entry.isDirectory()) {
      out.push(...walkTargetFiles(full, exts, baseDir));
    } else if (entry.isFile() && exts.has(path.extname(entry.name))) {
      out.push({ full, rel: path.relative(baseDir, full).replace(/\\/g, '/') });
    }
  }
  return out;
}

function extractParamNames(rawParams) {
  const cleaned = rawParams.replace(/\/\*[\s\S]*?\*\//g, '').trim();
  if (!cleaned) return [];
  const names = [];
  let depth = 0;
  let current = '';
  for (const ch of cleaned) {
    if (ch === '{' || ch === '[' || ch === '(') depth += 1;
    else if (ch === '}' || ch === ']' || ch === ')') depth = Math.max(0, depth - 1);
    if (ch === ',' && depth === 0) {
      names.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  if (current.trim()) names.push(current.trim());

  return names
    .map((p) => {
      const noDefault = p.split('=')[0].trim().replace(/^\.\.\./, '');
      if (noDefault.startsWith('{') || noDefault.startsWith('[')) return null; // destructuring anônimo
      const id = noDefault.match(/^[a-zA-Z_$][a-zA-Z0-9_$]*/);
      return id ? id[0] : null;
    })
    .filter(Boolean);
}

function parseJsDocBlock(rawComment) {
  const body = rawComment.replace(/^\/\*\*/, '').replace(/\*\/$/, '');
  const lines = body
    .split(/\r?\n/)
    .map((l) => l.replace(/^\s*\*\s?/, '').trim());
  const textLines = [];
  const params = [];
  let hasReturns = false;
  let hasRemarks = false;
  let hasFileOverview = false;

  for (const line of lines) {
    if (line.startsWith('@fileoverview')) {
      hasFileOverview = true;
      textLines.push(line.replace('@fileoverview', '').trim());
    } else if (line.startsWith('@param')) {
      const m = line.match(/^@param\s+(?:\{[^}]*\}\s+)?(?:\[([a-zA-Z0-9_$.]+)(?:=[^\]]*)?\]|([a-zA-Z0-9_$.]+))/);
      const paramName = m ? (m[1] || m[2]) : null;
      if (paramName && !paramName.includes('.')) {
        params.push(paramName);
      }
    } else if (/^@returns?\b/.test(line)) {
      hasReturns = true;
    } else if (/^@remarks\b/.test(line)) {
      hasRemarks = true;
    } else if (!line.startsWith('@')) {
      textLines.push(line.trim());
    }
  }

  const summary = textLines.join(' ').trim();
  return { raw: rawComment, summary, params, hasReturns, hasRemarks, hasFileOverview };
}

function findImmediateJsDoc(source, exportIndex) {
  const before = source.slice(0, exportIndex);
  const lastEnd = before.lastIndexOf('*/');
  if (lastEnd === -1) return null;
  if (before.slice(lastEnd + 2).trim().length > 0) return null;
  const lastStart = before.lastIndexOf('/**', lastEnd);
  if (lastStart === -1) return null;
  const parsed = parseJsDocBlock(before.slice(lastStart, lastEnd + 2));
  return parsed.hasFileOverview ? null : parsed;
}

function hasForbiddenPlaceholder(text, placeholders) {
  for (const ph of placeholders) {
    if (ph === '{{') {
      if (/\{\{[a-zA-Z0-9_.-]+\}\}/.test(text)) return true;
    } else if (text.includes(ph)) {
      return true;
    }
  }
  return false;
}

function extractFunctionBodySnippet(source, startIdx) {
  const braceIdx = source.indexOf('{', startIdx);
  if (braceIdx === -1) return '';
  let depth = 0;
  let i = braceIdx;
  const maxScan = Math.min(source.length, braceIdx + 6000);
  while (i < maxScan) {
    if (source[i] === '{') depth += 1;
    else if (source[i] === '}') {
      depth -= 1;
      if (depth === 0) return source.slice(braceIdx, i + 1);
    }
    i += 1;
  }
  return source.slice(braceIdx, maxScan);
}

/**
 * Valida a documentação inline de arquivos `.mjs`, `.js` e `.sh` no repositório alvo.
 *
 * @param {{ target: string, strict?: boolean, files?: string[] }} options Parâmetros de execução do validador.
 * @returns {object} Relatório estruturado com violações, dívida baseline e cobertura por entidade.
 */
export function validateInlineDocumentation({ target, strict = false, files = null }) {
  const root = path.resolve(target);
  if (!fs.existsSync(root)) {
    return { gateId: 'QG-INLINE', status: 'BLOCKED', ok: false, target: root, errors: [{ rule: 'TARGET_NOT_FOUND' }] };
  }

  const { policy } = loadValidationPolicy(root);
  const placeholders = policy.documentation?.forbiddenPlaceholders || ['TODO', 'TBD', 'FIXME', '{{', '<!-- Preencher'];

  const candidates = files
    ? files.map((f) => ({ full: path.resolve(root, f), rel: f.replace(/\\/g, '/') })).filter((f) => fs.existsSync(f.full))
    : walkTargetFiles(root, new Set(['.mjs', '.js', '.sh']), root);

  const errors = [];
  const baselineDebt = [];
  const warnings = [];
  let totalEntities = 0;
  let documentedEntities = 0;
  let checkedJsFiles = 0;
  let checkedShFiles = 0;

  const pushFinding = (rel, finding) => {
    const strictFile = strict || isStrictPath(rel, policy);
    if (finding.severity === 'error' && strictFile) {
      errors.push({ file: rel, ...finding });
    } else if (finding.severity === 'error') {
      baselineDebt.push({ file: rel, ...finding });
    } else if (strictFile) {
      errors.push({ file: rel, ...finding });
    } else {
      warnings.push({ file: rel, ...finding });
    }
  };

  for (const f of candidates) {
    const content = fs.readFileSync(f.full, 'utf8');
    const ext = path.extname(f.rel);

    if (ext === '.sh') {
      checkedShFiles += 1;
      totalEntities += 1;
      const headLines = content.split(/\r?\n/).slice(0, 12);
      const hasDocHeader = headLines.some((l) => /^#\s+\S{4,}/.test(l));
      if (hasDocHeader) {
        documentedEntities += 1;
      } else {
        pushFinding(f.rel, { rule: 'DOC-001', severity: 'error', line: 1, entity: f.rel, message: 'Script shell sem cabeçalho descritivo.' });
      }
      continue;
    }

    checkedJsFiles += 1;
    totalEntities += 1;
    const topBlockMatch = content.match(/^\s*(?:#![^\n]*\n\s*)?(\/\*\*[\s\S]*?\*\/)/);
    const topDoc = topBlockMatch ? parseJsDocBlock(topBlockMatch[1]) : null;
    if (topDoc && topDoc.hasFileOverview && topDoc.summary.length >= 10) {
      documentedEntities += 1;
    } else {
      pushFinding(f.rel, { rule: 'DOC-001', severity: 'error', line: 1, entity: f.rel, message: 'Módulo sem @fileoverview descritivo.' });
    }

    const seenSummaries = new Map();
    const exportRe = /^export\s+(?:async\s+)?(?:function\s+([a-zA-Z0-9_$]+)\s*\(([^)]*)\)|class\s+([a-zA-Z0-9_$]+))/gm;
    let m;
    while ((m = exportRe.exec(content)) !== null) {
      const entityName = m[1] || m[3];
      const rawParams = m[2] || '';
      const isClass = Boolean(m[3]);
      const line = content.slice(0, m.index).split(/\r?\n/).length;
      totalEntities += 1;

      const doc = findImmediateJsDoc(content, m.index);
      if (!doc) {
        pushFinding(f.rel, { rule: 'DOC-002', severity: 'error', line, entity: entityName, message: `Export "${entityName}" sem JSDoc.` });
        continue;
      }
      if (!doc.summary) {
        pushFinding(f.rel, { rule: 'DOC-008', severity: 'error', line, entity: entityName, message: `JSDoc vazio em "${entityName}".` });
        continue;
      }
      if (hasForbiddenPlaceholder(doc.raw, placeholders)) {
        pushFinding(f.rel, { rule: 'DOC-009', severity: 'error', line, entity: entityName, message: `Placeholder proibido em "${entityName}".` });
      }

      if (seenSummaries.has(doc.summary)) {
        pushFinding(f.rel, {
          rule: 'DOC-010',
          severity: 'warning',
          line,
          entity: entityName,
          message: `Descrição idêntica à de "${seenSummaries.get(doc.summary)}".`,
        });
      } else {
        seenSummaries.set(doc.summary, entityName);
      }

      documentedEntities += 1;

      if (!isClass) {
        const sigParams = extractParamNames(rawParams);
        for (const pName of sigParams) {
          if (!doc.params.includes(pName)) {
            pushFinding(f.rel, {
              rule: 'DOC-003',
              severity: 'warning',
              line,
              entity: entityName,
              message: `Parâmetro "${pName}" sem @param em "${entityName}".`,
            });
          }
        }
        for (const docParam of doc.params) {
          if (!sigParams.includes(docParam)) {
            pushFinding(f.rel, {
              rule: 'DOC-004',
              severity: 'error',
              line,
              entity: entityName,
              message: `@param "${docParam}" não existe na assinatura de "${entityName}".`,
            });
          }
        }
        const bodySnippet = extractFunctionBodySnippet(content, m.index);
        if (/\breturn\s+[^;\s}]/.test(bodySnippet) && !doc.hasReturns) {
          pushFinding(f.rel, {
            rule: 'DOC-005',
            severity: 'warning',
            line,
            entity: entityName,
            message: `Função "${entityName}" retorna valor sem @returns.`,
          });
        }
        if (SIDE_EFFECT_RE.test(bodySnippet) && !doc.hasRemarks && !/efeito|grava|escreve|executa|cria|remove/i.test(doc.summary)) {
          pushFinding(f.rel, {
            rule: 'DOC-007',
            severity: 'warning',
            line,
            entity: entityName,
            message: `Operação com efeitos colaterais "${entityName}" sem descrição de efeitos.`,
          });
        }
      }
    }
  }

  const coverageRatio = totalEntities > 0 ? Number((documentedEntities / totalEntities).toFixed(4)) : 1;
  return buildValidationReport({
    gateId: 'QG-INLINE',
    target: root,
    errors,
    baselineDebt,
    warnings,
    coverage: {
      totalEntities,
      documentedEntities,
      coverageRatio,
      checkedJsFiles,
      checkedShFiles,
    },
    extra: {
      strictPaths: policy.strictPaths,
      debtMode: policy.debtMode,
    },
  });
}
