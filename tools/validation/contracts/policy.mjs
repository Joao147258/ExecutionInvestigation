/**
 * @fileoverview Contratos de política declarativa, catálogo de regras e construção
 * de relatórios da feature `tools/validation/`.
 */

import fs from 'node:fs';
import path from 'node:path';

export const VALIDATION_POLICY_SCHEMA_VERSION = '1.0';

export const DEFAULT_VALIDATION_POLICY = Object.freeze({
  schemaVersion: VALIDATION_POLICY_SCHEMA_VERSION,
  debtMode: 'report-baseline',
  strictPaths: ['tools/validation/'],
  documentation: {
    publicExports: 'required',
    criticalOperations: 'required',
    trivialInternalFunctions: 'optional',
    forbiddenPlaceholders: ['TODO', 'TBD', 'FIXME', '{{', '<!-- Preencher'],
  },
  skills: {
    validateReferences: true,
    validateScripts: true,
    profiles: ['operational', 'governance', 'template'],
    behavioralScenariosForCriticalSkills: true,
  },
  scripts: {
    requireContract: true,
    validateArguments: true,
    classifyEffects: true,
    classifications: ['entrypoint', 'wrapper', 'hook', 'build', 'verifier', 'utility'],
  },
  technologyCoverage: {
    supported: ['.mjs', '.js', '.sh', '.json', '.md'],
    optionalTooling: ['.ts', '.mts'],
    limitations: [
      'Análise estática de JSDoc cobre ESM/JS sem inferência completa de tipos TypeScript.',
      'Scripts .ps1 não são analisados sintaticamente em ambiente Linux sem pwsh.',
    ],
  },
});

export const RULE_CATALOG = Object.freeze({
  'DOC-001': { id: 'DOC-001', category: 'inline', severity: 'error', description: 'Módulo obrigatório sem documentação de responsabilidade (@fileoverview ou cabeçalho).' },
  'DOC-002': { id: 'DOC-002', category: 'inline', severity: 'error', description: 'Função ou classe pública exportada sem documentação inline.' },
  'DOC-003': { id: 'DOC-003', category: 'inline', severity: 'warning', description: 'Parâmetro da assinatura sem tag @param correspondente.' },
  'DOC-004': { id: 'DOC-004', category: 'inline', severity: 'error', description: 'Tag @param documenta parâmetro inexistente na assinatura.' },
  'DOC-005': { id: 'DOC-005', category: 'inline', severity: 'warning', description: 'Função pública sem tag @returns.' },
  'DOC-007': { id: 'DOC-007', category: 'inline', severity: 'warning', description: 'Operação com efeitos colaterais sem descrição explícita de efeitos.' },
  'DOC-008': { id: 'DOC-008', category: 'inline', severity: 'error', description: 'Bloco de documentação obrigatória vazio.' },
  'DOC-009': { id: 'DOC-009', category: 'inline', severity: 'error', description: 'Placeholder proibido detectado na documentação.' },
  'DOC-010': { id: 'DOC-010', category: 'inline', severity: 'warning', description: 'Descrição duplicada sem justificativa entre entidades distintas do módulo.' },
  'CONS-001': { id: 'CONS-001', category: 'consistency', severity: 'error', description: 'Feature registrada em fma.config.json sem README.md ou cobertura documental mínima.' },
  'CONS-002': { id: 'CONS-002', category: 'consistency', severity: 'warning', description: 'Divergência factual entre subcomandos CLI e documentação de referência.' },
  'CONS-003': { id: 'CONS-003', category: 'consistency', severity: 'error', description: 'Quality Gate em verify-all.mjs sem documentação em docs/how-to/quality-gates.md.' },
  'CONS-004': { id: 'CONS-004', category: 'consistency', severity: 'error', description: 'Placeholder proibido encontrado em documentação pública.' },
  'SKL-001': { id: 'SKL-001', category: 'skills', severity: 'error', description: 'Skill sem arquivo principal SKILL.md.' },
  'SKL-002': { id: 'SKL-002', category: 'skills', severity: 'error', description: 'Frontmatter YAML ausente ou inválido na skill.' },
  'SKL-003': { id: 'SKL-003', category: 'skills', severity: 'error', description: 'Campo name da skill incompatível com o diretório.' },
  'SKL-004': { id: 'SKL-004', category: 'skills', severity: 'error', description: 'Descrição obrigatória ausente ou fora dos limites esperados.' },
  'SKL-005': { id: 'SKL-005', category: 'skills', severity: 'error', description: 'Referência Markdown quebrada dentro da skill.' },
  'SKL-006': { id: 'SKL-006', category: 'skills', severity: 'error', description: 'Script referenciado pela skill não encontrado no repositório.' },
  'SKL-008': { id: 'SKL-008', category: 'skills', severity: 'error', description: 'Caminho particular inserido em skill distribuível.' },
  'SKL-009': { id: 'SKL-009', category: 'skills', severity: 'error', description: 'Placeholder não resolvido na skill.' },
  'SKL-010': { id: 'SKL-010', category: 'skills', severity: 'warning', description: 'Contrato obrigatório de entrada ausente conforme perfil da skill.' },
  'SKL-012': { id: 'SKL-012', category: 'skills', severity: 'warning', description: 'Critério de conclusão ou verificação ausente conforme perfil da skill.' },
  'SKL-014': { id: 'SKL-014', category: 'skills', severity: 'warning', description: 'Operação sensível mencionada sem declaração de restrição ou confirmação.' },
  'SCR-001': { id: 'SCR-001', category: 'scripts', severity: 'error', description: 'Script operacional sem responsabilidade declarada.' },
  'SCR-002': { id: 'SCR-002', category: 'scripts', severity: 'error', description: 'Erro de sintaxe detectado no script.' },
  'SCR-005': { id: 'SCR-005', category: 'scripts', severity: 'error', description: 'Caminho pessoal hardcoded no script.' },
  'SCR-008': { id: 'SCR-008', category: 'scripts', severity: 'warning', description: 'Ausência de tratamento explícito de falha (set -e/set -eu ou exitCode).' },
  'SCR-010': { id: 'SCR-010', category: 'scripts', severity: 'warning', description: 'Wrapper com volume de código indicativo de lógica funcional indevida.' },
});

/**
 * Carrega a política declarativa de validação (`validation.policy.json`) do alvo,
 * aplicando valores padrão seguros quando o manifesto não existir.
 *
 * @param {string} target Diretório raiz do projeto alvo.
 * @returns {{ present: boolean, path: string, policy: object }} Política efetiva e metadados de origem.
 */
export function loadValidationPolicy(target) {
  const root = path.resolve(target);
  const policyPath = path.join(root, 'validation.policy.json');
  if (!fs.existsSync(policyPath)) {
    return { present: false, path: policyPath, policy: DEFAULT_VALIDATION_POLICY };
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(policyPath, 'utf8'));
    return {
      present: true,
      path: policyPath,
      policy: {
        ...DEFAULT_VALIDATION_POLICY,
        ...parsed,
        documentation: { ...DEFAULT_VALIDATION_POLICY.documentation, ...(parsed.documentation || {}) },
        skills: { ...DEFAULT_VALIDATION_POLICY.skills, ...(parsed.skills || {}) },
        scripts: { ...DEFAULT_VALIDATION_POLICY.scripts, ...(parsed.scripts || {}) },
        technologyCoverage: { ...DEFAULT_VALIDATION_POLICY.technologyCoverage, ...(parsed.technologyCoverage || {}) },
      },
    };
  } catch {
    return { present: true, path: policyPath, policy: DEFAULT_VALIDATION_POLICY };
  }
}

/**
 * Determina se um caminho relativo pertence aos caminhos estritos configurados na política.
 *
 * @param {string} relPath Caminho relativo normalizado com barras `/`.
 * @param {object} policy Política declarativa carregada.
 * @returns {boolean} Verdadeiro quando violações no arquivo devem bloquear imediatamente.
 */
export function isStrictPath(relPath, policy) {
  const strictPaths = Array.isArray(policy?.strictPaths) ? policy.strictPaths : [];
  const norm = String(relPath || '').replace(/\\/g, '/');
  return strictPaths.some((prefix) => norm === prefix || norm.startsWith(prefix));
}

/**
 * Constrói o envelope padronizado de resultado de um validador de governança.
 *
 * @param {{ gateId: string, target: string, errors?: Array<object>, baselineDebt?: Array<object>, warnings?: Array<object>, coverage?: object, extra?: object }} input Dados consolidados do validador.
 * @returns {object} Relatório estruturado compatível com Quality Gates (`PASS`, `FAIL`, `BLOCKED`, `NOT_APPLICABLE`).
 */
export function buildValidationReport({
  gateId,
  target,
  errors = [],
  baselineDebt = [],
  warnings = [],
  coverage = {},
  extra = {},
}) {
  const ok = errors.length === 0;
  return {
    gateId,
    status: ok ? 'PASS' : 'FAIL',
    ok,
    target: path.resolve(target),
    deterministicOnly: true,
    semanticReviewRequired: true,
    errors,
    baselineDebt,
    warnings,
    coverage,
    ...extra,
  };
}
