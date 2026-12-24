/**
 * @fileoverview Modelo declarativo das Ondas 0–9 de evolução do ExecutionInvestigation.
 *
 * Separa explicitamente:
 * - Informações declaradas no planejamento (`DEVELOPMENT_WAVES`)
 * - Evidências observadas no repositório (`observed`)
 * - Resultados comprovados por Quality Gates / testes (`verified`)
 *
 * Invariante: Nenhuma onda é marcada como `VERIFICADA` ou concluída apenas por
 * possuir documentação ou planejamento.
 */

export const WAVE_STATUS = Object.freeze({
  PLANNED: 'PLANEJADA',
  IN_PROGRESS: 'EM_ANDAMENTO',
  OBSERVED: 'OBSERVADA',
  VERIFIED: 'VERIFICADA',
  BLOCKED: 'BLOQUEADA',
});

/**
 * @typedef {Object} WaveDefinition
 * @property {string} id
 * @property {number} order
 * @property {string} title
 * @property {string} objective
 * @property {string[]} scope
 * @property {string[]} dependencies
 * @property {string[]} plannedChanges
 * @property {string[]} requiredVerifications
 * @property {string|null} futureFeature
 * @property {string} plannedStatus
 */

/** @type {readonly WaveDefinition[]} */
export const DEVELOPMENT_WAVES = Object.freeze([
  Object.freeze({
    id: 'wave-0',
    order: 0,
    title: 'Onda 0 — Baseline e Laboratório Persistente',
    objective: 'Capturar baseline inicial, preparar o laboratório isolado operacao-limite-dev e estabilizar pré-requisitos.',
    scope: ['tools/labs/', 'tools/sandbox/', 'templates/labs/', '.local/laboratories/'],
    dependencies: [],
    plannedChanges: ['Parâmetros do laboratório operacao-limite-dev', 'Templates v1.1 e LCP mínimo', 'Inventário baseline'],
    requiredVerifications: ['node --test tests/labs/*.test.mjs', 'node scripts/verify-all.mjs --target . --profile fast'],
    futureFeature: 'tools/tree-project (MVP TP-00..TP-03)',
    plannedStatus: WAVE_STATUS.IN_PROGRESS,
  }),
  Object.freeze({
    id: 'wave-1',
    order: 1,
    title: 'Onda 1 — Consolidação de Sandbox e Labs',
    objective: 'Consolidar recursos de sandbox/ e templates/labs/ dentro de suas features proprietárias.',
    scope: ['tools/sandbox/', 'tools/labs/', 'sandbox/', 'lab/', 'templates/labs/'],
    dependencies: ['wave-0'],
    plannedChanges: ['Mover sandbox/ e lab/docker-sandbox/ para tools/sandbox/', 'Migrar templates/labs/ para tools/labs/templates/'],
    requiredVerifications: ['QG-ARCH', 'node --test tests/sandbox/*.test.mjs', 'node --test tests/labs/*.test.mjs'],
    futureFeature: null,
    plannedStatus: WAVE_STATUS.PLANNED,
  }),
  Object.freeze({
    id: 'wave-2',
    order: 2,
    title: 'Onda 2 — Formalização do Starter Kit',
    objective: 'Criar a feature tools/starter-kit/ e remover acoplamento direto de bin/ para scripts/.',
    scope: ['tools/starter-kit/', 'scripts/starter-kit/', 'scripts/build-starter-kit.mjs', 'templates/starter-kit/'],
    dependencies: ['wave-1'],
    plannedChanges: ['Formalizar tools/starter-kit/ em fma.config.json', 'Reduzir scripts/build-starter-kit.mjs a shim fino'],
    requiredVerifications: ['node scripts/build-starter-kit.mjs', 'QG-DIST', 'node --test tests/distribution/*.test.mjs'],
    futureFeature: null,
    plannedStatus: WAVE_STATUS.PLANNED,
  }),
  Object.freeze({
    id: 'wave-3',
    order: 3,
    title: 'Onda 3 — Execution History, Wrappers e Testes',
    objective: 'Consolidar lógica de scripts/history/ em tools/execution-history/ e aproximar testes das features.',
    scope: ['tools/execution-history/', 'scripts/history/', 'tests/'],
    dependencies: ['wave-2'],
    plannedChanges: ['Extrair implementação de scripts/history/', 'Colocalizar testes unitários nas features'],
    requiredVerifications: ['QG-BEH', 'QG-INT', 'node --test tests/core/*.test.mjs'],
    futureFeature: null,
    plannedStatus: WAVE_STATUS.PLANNED,
  }),
  Object.freeze({
    id: 'wave-4',
    order: 4,
    title: 'Onda 4 — Platform, Validation e Fronteiras FMA',
    objective: 'Separar primitivas transversais de tools/platform/ e formalizar tools/validation/.',
    scope: ['tools/platform/', 'tools/validation/', 'fma.config.json'],
    dependencies: ['wave-3'],
    plannedChanges: ['Extrair quality-checks/fma-verifier para tools/validation/', 'Expandir verificador FMA'],
    requiredVerifications: ['QG-ARCH', 'QG-CODE', 'QG-SEC', 'QG-PORT'],
    futureFeature: 'tools/validation',
    plannedStatus: WAVE_STATUS.PLANNED,
  }),
  Object.freeze({
    id: 'wave-5',
    order: 5,
    title: 'Onda 5 — Architecture Intelligence',
    objective: 'Implementar grafo arquitetural e perspectivas declarada, observada, planejada e verificada.',
    scope: ['tools/architecture/', 'fma.config.json'],
    dependencies: ['wave-0', 'wave-4'],
    plannedChanges: ['Criar feature tools/architecture/ consumindo TreeProject', 'Gerar projeções para UI e documentação'],
    requiredVerifications: ['QG-ARCH', 'QG-DOCS'],
    futureFeature: 'tools/architecture',
    plannedStatus: WAVE_STATUS.PLANNED,
  }),
  Object.freeze({
    id: 'wave-6',
    order: 6,
    title: 'Onda 6 — Execution Pipeline',
    objective: 'Orquestrar ciclo de vida de implementações integrando investigação, arquitetura e validação.',
    scope: ['tools/execution-pipeline/'],
    dependencies: ['wave-5'],
    plannedChanges: ['Criar feature tools/execution-pipeline/ com baseline, execução, reconciliação e evidências'],
    requiredVerifications: ['QG-ARCH', 'QG-BEH'],
    futureFeature: 'tools/execution-pipeline',
    plannedStatus: WAVE_STATUS.PLANNED,
  }),
  Object.freeze({
    id: 'wave-7',
    order: 7,
    title: 'Onda 7 — Evolução de LCP e LRP',
    objective: 'Integrar snapshots estruturais e 4 modos de reconstrução ao contexto e retorno de laboratórios.',
    scope: ['tools/labs/context/', 'tools/labs/lcp-minimal.mjs'],
    dependencies: ['wave-6'],
    plannedChanges: ['LCP completo com snapshots', 'LRP com exportação e rastreabilidade de experimentos'],
    requiredVerifications: ['node --test tests/labs/*.test.mjs'],
    futureFeature: null,
    plannedStatus: WAVE_STATUS.PLANNED,
  }),
  Object.freeze({
    id: 'wave-8',
    order: 8,
    title: 'Onda 8 — Extensão Docker Desktop e Engineering UI',
    objective: 'Estabilizar ponte segura, extrair Engineering UI desacoplada do SDK Docker e preparar pontos de integração.',
    scope: ['integrations/engineering-ui/', 'integrations/docker-desktop-extension/', 'fma.config.json'],
    dependencies: ['wave-0'],
    plannedChanges: ['Catálogo formal de 28 operações', 'Central de desenvolvimento', 'Modo de pré-visualização independente'],
    requiredVerifications: ['QG-ARCH', 'QG-CONT', 'node --test tests/labs/*.test.mjs'],
    futureFeature: null,
    plannedStatus: WAVE_STATUS.IN_PROGRESS,
  }),
  Object.freeze({
    id: 'wave-9',
    order: 9,
    title: 'Onda 9 — Integração e Homologação em Consumidores',
    objective: 'Validar distribuição completa do Starter Kit e das novas capacidades em projetos consumidores.',
    scope: ['dist/starter-kit/', 'tests/integration/'],
    dependencies: ['wave-7', 'wave-8'],
    plannedChanges: ['Homologação de consumidores sintéticos e reais', 'Validação release'],
    requiredVerifications: ['node scripts/verify-all.mjs --target . --profile release'],
    futureFeature: null,
    plannedStatus: WAVE_STATUS.PLANNED,
  }),
]);

/**
 * Combina o planejamento declarativo das ondas com evidências reais observadas.
 * Nunca promove uma onda para `VERIFICADA` sem evidência explícita de execução de gate/teste.
 *
 * @param {readonly WaveDefinition[]} waves
 * @param {Record<string, { status?: string, evidence?: string[], divergences?: string[], pending?: string[], observedChanges?: string[] }>} [observedMap]
 */
export function mergeWaveObservations(waves = DEVELOPMENT_WAVES, observedMap = {}) {
  return waves.map((w) => {
    const obs = observedMap[w.id] || {};
    return {
      ...w,
      observedStatus: obs.status || w.plannedStatus,
      evidence: Array.isArray(obs.evidence) ? obs.evidence : [],
      divergences: Array.isArray(obs.divergences) ? obs.divergences : [],
      pending: Array.isArray(obs.pending) ? obs.pending : w.plannedChanges,
      observedChanges: Array.isArray(obs.observedChanges) ? obs.observedChanges : [],
      verifiedByExecution: obs.status === WAVE_STATUS.VERIFIED,
    };
  });
}
