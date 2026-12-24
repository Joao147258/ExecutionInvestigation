/**
 * @fileoverview Catálogo formal de operações e contratos da Engineering UI (`v2.0`).
 *
 * Define todas as operações registradas que a interface pode solicitar ao adaptador
 * hospedeiro, separando explicitamente efeitos (`read`, `verify`, `mutate`, `destructive`),
 * pré-requisitos, timeouts, limites de saída, estados de erro e negociação de versão.
 *
 * Invariante: A interface apenas seleciona operações registradas neste catálogo e
 * envia parâmetros estruturados; nunca constrói comandos shell arbitrários.
 */

export const CONTRACT_VERSION = '2.0';
export const MIN_COMPATIBLE_CONTRACT_VERSION = '1.0';
export const SUPPORTED_CONTRACT_VERSIONS = Object.freeze(['1.0', '2.0']);
export const DEFAULT_MAX_OUTPUT_BYTES = 512 * 1024;
export const EFFECT_TYPES = Object.freeze(['read', 'verify', 'mutate', 'destructive']);

/**
 * @typedef {'read'|'verify'|'mutate'|'destructive'} OperationEffect
 * @typedef {'read'|'verify'|'mutate'} LegacyOperationMode
 *
 * @typedef {Object} OperationSpec
 * @property {string} id Identificador único da operação no catálogo.
 * @property {string} contractVersion Versão do contrato da operação.
 * @property {string} capability Feature ou subsistema responsável no backend.
 * @property {OperationEffect} effect Classificação real de efeito colateral.
 * @property {LegacyOperationMode} legacyMode Modo legado para compatibilidade v1.0.
 * @property {string} scope Escopo autorizado de execução.
 * @property {string[]} prerequisites Pré-requisitos operacionais.
 * @property {number} timeoutMs Limite de execução em milissegundos.
 * @property {number} maxOutputBytes Limite máximo de stdout em bytes.
 * @property {boolean} requiresConfirmation Se exige confirmação explícita antes de executar.
 * @property {number} cacheTtlMs Validade de cache em ms (0 = sem cache).
 * @property {Record<string, string>} inputSchema Descrição tipada dos parâmetros aceitos.
 * @property {string} outputSummary Resumo estruturado do payload de saída.
 * @property {string[]} errorStates Estados de erro possíveis.
 * @property {string} description Finalidade operacional.
 */

/**
 * @typedef {Object} OperationRequest
 * @property {string} action Identificador da operação registrada.
 * @property {Record<string, unknown>} [params] Parâmetros estruturados permitidos.
 * @property {boolean} [confirmed] Confirmação explícita para mutações/destrutivas.
 * @property {string} [clientContractVersion] Versão de contrato anunciada pelo cliente.
 * @property {string} [requestedBy] Origem da solicitação para rastreabilidade.
 */

/**
 * @typedef {Object} OperationResult
 * @property {boolean} ok
 * @property {string} [schemaVersion]
 * @property {string} [contractVersion]
 * @property {string} [bridgeVersion]
 * @property {string} [action]
 * @property {OperationEffect} [effect]
 * @property {string} [mode]
 * @property {boolean} [blocked]
 * @property {boolean} [unavailable]
 * @property {boolean} [truncated]
 * @property {number|null} [exitCode]
 * @property {string} [startedAt]
 * @property {string} [finishedAt]
 * @property {number} [durationMs]
 * @property {string} [timestamp]
 * @property {any} [data]
 * @property {string|null} [error]
 * @property {string} [hint]
 */

/**
 * @typedef {Object} OperationAuditEntry
 * @property {string} id
 * @property {string} action
 * @property {OperationEffect} effect
 * @property {string} requestedBy
 * @property {string} component
 * @property {string} environment
 * @property {string} contractVersion
 * @property {string} startedAt
 * @property {string} finishedAt
 * @property {number} durationMs
 * @property {number|null} exitCode
 * @property {'COMPLETED'|'FAILED'|'BLOCKED'|'ERROR'|'UNAVAILABLE'|'STALE'} status
 * @property {string|null} error
 */

/**
 * @typedef {Object} EngineeringAdapter
 * @property {string} id Identificador do adaptador (ex.: 'docker-desktop', 'mock').
 * @property {string} environment Ambiente alvo ('host-bridge' | 'mock').
 * @property {string} clientContractVersion Versão de contrato do cliente.
 * @property {(action: string, params?: Record<string, unknown>, options?: { confirmed?: boolean, requestedBy?: string }) => Promise<OperationResult>} invoke
 */

function op(spec) {
  return Object.freeze({
    contractVersion: CONTRACT_VERSION,
    maxOutputBytes: DEFAULT_MAX_OUTPUT_BYTES,
    prerequisites: Object.freeze([]),
    errorStates: Object.freeze(['ACTION_NOT_ALLOWED', 'INVALID_ARGUMENT', 'COMMAND_TIMEOUT', 'HOST_BRIDGE_ERROR']),
    ...spec,
  });
}

/** @type {Readonly<Record<string, OperationSpec>>} */
export const OPERATION_CATALOG = Object.freeze({
  'host:inventory': op({
    id: 'host:inventory',
    capability: 'tools/machine',
    effect: 'read',
    legacyMode: 'read',
    scope: 'host-machine',
    timeoutMs: 8000,
    requiresConfirmation: false,
    cacheTtlMs: 30000,
    inputSchema: {},
    outputSummary: 'SO, arquitetura, runtimes (node, git, docker, sbx) e caminhos seguros.',
    description: 'Coleta inventário determinístico do ambiente principal.',
  }),
  'host:doctor': op({
    id: 'host:doctor',
    capability: 'tools/machine',
    effect: 'read',
    legacyMode: 'read',
    scope: 'host-machine',
    timeoutMs: 10000,
    requiresConfirmation: false,
    cacheTtlMs: 20000,
    inputSchema: {},
    outputSummary: 'Diagnóstico sanitizado de ~/.ambiente, ~/.gemini e ~/.agents.',
    description: 'Verifica saúde e higiene das configurações locais sem expor segredos.',
  }),
  'projects:list': op({
    id: 'projects:list',
    capability: 'tools/projects',
    effect: 'read',
    legacyMode: 'read',
    scope: 'catalog-projects',
    timeoutMs: 8000,
    requiresConfirmation: false,
    cacheTtlMs: 20000,
    inputSchema: {},
    outputSummary: 'Lista de projetos catalogados com branch, estado Git e status.',
    description: 'Lê o catálogo de projetos conhecidos.',
  }),
  'projects:doctor': op({
    id: 'projects:doctor',
    capability: 'tools/projects',
    effect: 'verify',
    legacyMode: 'read',
    scope: 'authorized-project-roots',
    timeoutMs: 12000,
    requiresConfirmation: false,
    cacheTtlMs: 0,
    inputSchema: { target: 'string (caminho confinado a raízes autorizadas)' },
    outputSummary: 'Estado Git, config, portabilidade e fronteiras FMA do projeto.',
    errorStates: ['INVALID_TARGET_PATH', 'PATH_TRAVERSAL_BLOCKED', 'SYMLINK_ESCAPE_BLOCKED', 'TARGET_NOT_FOUND'],
    description: 'Executa diagnóstico FMA, portabilidade e Git em um projeto autorizado.',
  }),
  'sandbox:doctor': op({
    id: 'sandbox:doctor',
    capability: 'tools/sandbox',
    effect: 'read',
    legacyMode: 'read',
    scope: 'sbx-host',
    timeoutMs: 12000,
    requiresConfirmation: false,
    cacheTtlMs: 15000,
    inputSchema: {},
    outputSummary: 'Estado operacional SBX, /dev/kvm, contextos Docker, daemon e autenticação.',
    description: 'Diagnostica disponibilidade e pré-requisitos do SBX no host.',
  }),
  'sandbox:status': op({
    id: 'sandbox:status',
    capability: 'tools/sandbox',
    effect: 'read',
    legacyMode: 'read',
    scope: 'sbx-daemon',
    timeoutMs: 8000,
    requiresConfirmation: false,
    cacheTtlMs: 10000,
    inputSchema: {},
    outputSummary: 'Status do daemon sandboxd e conectividade.',
    description: 'Consulta o estado atual do daemon SBX.',
  }),
  'sandbox:logs': op({
    id: 'sandbox:logs',
    capability: 'tools/sandbox',
    effect: 'read',
    legacyMode: 'read',
    scope: 'sbx-daemon',
    timeoutMs: 8000,
    requiresConfirmation: false,
    cacheTtlMs: 5000,
    inputSchema: { tail: 'integer (1..500)' },
    outputSummary: 'Últimas linhas de log do daemon SBX.',
    description: 'Consulta logs do daemon SBX com limite de linhas.',
  }),
  'lab:list': op({
    id: 'lab:list',
    capability: 'tools/labs',
    effect: 'read',
    legacyMode: 'read',
    scope: 'labs-and-sandboxes',
    timeoutMs: 10000,
    requiresConfirmation: false,
    cacheTtlMs: 10000,
    inputSchema: {},
    outputSummary: 'Sandboxes SBX e estados persistidos de laboratórios gerenciados.',
    description: 'Lista laboratórios gerenciados e sandboxes externas.',
  }),
  'lab:templates': op({
    id: 'lab:templates',
    capability: 'tools/labs',
    effect: 'read',
    legacyMode: 'read',
    scope: 'repo-templates',
    timeoutMs: 8000,
    requiresConfirmation: false,
    cacheTtlMs: 30000,
    inputSchema: { target: 'string (opcional, confinado)' },
    outputSummary: 'Catálogo de templates públicos de laboratório e validade do schema.',
    description: 'Lista templates disponíveis no repositório.',
  }),
  'lab:doctor': op({
    id: 'lab:doctor',
    capability: 'tools/labs',
    effect: 'read',
    legacyMode: 'read',
    scope: 'labs-provisioner',
    timeoutMs: 12000,
    requiresConfirmation: false,
    cacheTtlMs: 15000,
    inputSchema: { target: 'string (opcional, confinado)' },
    outputSummary: 'Saúde do provisionador de laboratórios e pré-requisitos.',
    description: 'Verifica pré-requisitos para provisionamento de laboratórios.',
  }),
  'lab:plan': op({
    id: 'lab:plan',
    capability: 'tools/labs',
    effect: 'read',
    legacyMode: 'read',
    scope: 'repo-and-lab-params',
    timeoutMs: 15000,
    requiresConfirmation: false,
    cacheTtlMs: 0,
    inputSchema: {
      template: 'slug (obrigatório)',
      name: 'safeId (opcional)',
      paramsFile: 'string (caminho .json confinado a .local/laboratories/)',
      params: 'Record<string, string> (chaves [A-Z0-9_]+)',
    },
    outputSummary: 'Plano determinístico de criação sem efeitos colaterais.',
    errorStates: ['INVALID_TEMPLATE', 'INVALID_IDENTIFIER', 'PATH_TRAVERSAL_BLOCKED', 'PARAMS_FILE_NOT_CONFINED'],
    description: 'Pré-visualiza o provisionamento de um laboratório com template e parâmetros.',
  }),
  'lab:create': op({
    id: 'lab:create',
    capability: 'tools/labs',
    effect: 'mutate',
    legacyMode: 'mutate',
    scope: 'sbx-and-lab-state',
    prerequisites: ['sbx-ready', 'template-valid'],
    timeoutMs: 120000,
    requiresConfirmation: true,
    cacheTtlMs: 0,
    inputSchema: {
      template: 'slug (obrigatório)',
      name: 'safeId (opcional)',
      paramsFile: 'string (caminho .json confinado a .local/laboratories/)',
      params: 'Record<string, string>',
    },
    outputSummary: 'Estado do laboratório criado, LCP gerado e resumo de provisionamento.',
    errorStates: ['CONFIRMATION_REQUIRED', 'INVALID_TEMPLATE', 'PARAMS_FILE_NOT_CONFINED', 'COMMAND_TIMEOUT'],
    description: 'Cria um novo laboratório isolado após confirmação explícita.',
  }),
  'lab:inspect': op({
    id: 'lab:inspect',
    capability: 'tools/labs',
    effect: 'read',
    legacyMode: 'read',
    scope: 'lab-instance',
    timeoutMs: 10000,
    requiresConfirmation: false,
    cacheTtlMs: 8000,
    inputSchema: { name: 'safeId (obrigatório)' },
    outputSummary: 'Metadados detalhados, LCP/LRP, rede, configuração e projetos do laboratório.',
    description: 'Inspeciona uma instância de laboratório.',
  }),
  'lab:start': op({
    id: 'lab:start',
    capability: 'tools/labs',
    effect: 'mutate',
    legacyMode: 'mutate',
    scope: 'lab-instance',
    timeoutMs: 60000,
    requiresConfirmation: true,
    cacheTtlMs: 0,
    inputSchema: { name: 'safeId (obrigatório)' },
    outputSummary: 'Resultado da inicialização da instância.',
    description: 'Inicia um laboratório parado.',
  }),
  'lab:stop': op({
    id: 'lab:stop',
    capability: 'tools/labs',
    effect: 'mutate',
    legacyMode: 'mutate',
    scope: 'lab-instance',
    timeoutMs: 30000,
    requiresConfirmation: true,
    cacheTtlMs: 0,
    inputSchema: { name: 'safeId (obrigatório)' },
    outputSummary: 'Resultado da parada da instância.',
    description: 'Para um laboratório em execução.',
  }),
  'lab:verify': op({
    id: 'lab:verify',
    capability: 'tools/labs',
    effect: 'verify',
    legacyMode: 'verify',
    scope: 'lab-instance',
    prerequisites: ['lab-running'],
    timeoutMs: 120000,
    requiresConfirmation: false,
    cacheTtlMs: 0,
    inputSchema: {
      name: 'safeId (obrigatório)',
      template: 'slug (opcional)',
      validationProfile: 'slug (opcional)',
    },
    outputSummary: 'Resultados de comandos de validação e quality gates dentro do laboratório.',
    description: 'Executa verificações autorizadas dentro de um laboratório.',
  }),
  'lab:logs': op({
    id: 'lab:logs',
    capability: 'tools/labs',
    effect: 'read',
    legacyMode: 'read',
    scope: 'lab-instance',
    timeoutMs: 10000,
    requiresConfirmation: false,
    cacheTtlMs: 5000,
    inputSchema: { name: 'safeId (obrigatório)', tail: 'integer (1..500)' },
    outputSummary: 'Logs da instância do laboratório.',
    description: 'Consulta logs de um laboratório.',
  }),
  'lab:processes': op({
    id: 'lab:processes',
    capability: 'tools/labs',
    effect: 'read',
    legacyMode: 'read',
    scope: 'lab-instance',
    timeoutMs: 10000,
    requiresConfirmation: false,
    cacheTtlMs: 5000,
    inputSchema: { name: 'safeId (obrigatório)' },
    outputSummary: 'Processos em execução dentro do laboratório.',
    description: 'Lista processos ativos no laboratório.',
  }),
  'lab:containers': op({
    id: 'lab:containers',
    capability: 'tools/labs',
    effect: 'read',
    legacyMode: 'read',
    scope: 'lab-instance',
    timeoutMs: 10000,
    requiresConfirmation: false,
    cacheTtlMs: 5000,
    inputSchema: { name: 'safeId (obrigatório)' },
    outputSummary: 'Containers internos do laboratório.',
    description: 'Lista containers dentro do laboratório.',
  }),
  'lab:open': op({
    id: 'lab:open',
    capability: 'tools/labs',
    effect: 'mutate',
    legacyMode: 'read',
    scope: 'lab-instance',
    timeoutMs: 10000,
    requiresConfirmation: false,
    cacheTtlMs: 0,
    inputSchema: {
      name: 'safeId (obrigatório)',
      project: 'safeId (opcional)',
      agent: 'antigravity | shell (opcional)',
      apply: 'boolean (opcional; se true exige confirmação)',
    },
    outputSummary: 'Comando seguro de abertura (dry-run por padrão ou execução com apply).',
    description: 'Resolve ou executa abertura controlada de projeto no laboratório.',
  }),
  'lab:rm': op({
    id: 'lab:rm',
    capability: 'tools/labs',
    effect: 'destructive',
    legacyMode: 'mutate',
    scope: 'lab-instance',
    prerequisites: ['lrp-exported-or-force'],
    timeoutMs: 30000,
    requiresConfirmation: true,
    cacheTtlMs: 0,
    inputSchema: { name: 'safeId (obrigatório)' },
    outputSummary: 'Resultado da remoção do laboratório.',
    errorStates: ['CONFIRMATION_REQUIRED', 'RESULT_EXPORT_REQUIRED_BEFORE_REMOVAL'],
    description: 'Remove permanentemente um laboratório após confirmação.',
  }),
  'lab:requirements': op({
    id: 'lab:requirements',
    capability: 'tools/labs',
    effect: 'read',
    legacyMode: 'read',
    scope: 'authorized-project-roots',
    timeoutMs: 8000,
    requiresConfirmation: false,
    cacheTtlMs: 20000,
    inputSchema: { target: 'string (opcional, confinado)' },
    outputSummary: 'Requisitos RF/RNF declarados e vínculos com verificadores.',
    description: 'Carrega requisitos e cobertura do projeto.',
  }),
  'lab:compare': op({
    id: 'lab:compare',
    capability: 'tools/labs',
    effect: 'read',
    legacyMode: 'read',
    scope: 'host-vs-lab',
    timeoutMs: 12000,
    requiresConfirmation: false,
    cacheTtlMs: 0,
    inputSchema: { name: 'safeId (obrigatório)', hostTarget: 'string (opcional, confinado)' },
    outputSummary: 'Diferenças de branch, commit, arquivos e regressões entre host e laboratório.',
    description: 'Compara estado do projeto no host com um laboratório.',
  }),
  'lab:executions': op({
    id: 'lab:executions',
    capability: 'tools/labs',
    effect: 'read',
    legacyMode: 'read',
    scope: 'execution-history-metadata',
    timeoutMs: 12000,
    requiresConfirmation: false,
    cacheTtlMs: 15000,
    inputSchema: {
      limit: 'integer (1..200)',
      project: 'safeId (opcional)',
      environment: 'host | ambiente (opcional)',
    },
    outputSummary: 'Metadados de sessões de execução sem transcripts integrais.',
    description: 'Lista resumos de sessões do Execution History.',
  }),
  'lab:experiments': op({
    id: 'lab:experiments',
    capability: 'tools/labs',
    effect: 'read',
    legacyMode: 'read',
    scope: 'labs-experiments',
    timeoutMs: 8000,
    requiresConfirmation: false,
    cacheTtlMs: 15000,
    inputSchema: {},
    outputSummary: 'Experimentos registrados com métricas e sinalização de custos estimados.',
    description: 'Lista registros de experimentos.',
  }),
  'dev:project-baseline': op({
    id: 'dev:project-baseline',
    capability: 'host-bridge/baseline',
    effect: 'read',
    legacyMode: 'read',
    scope: 'repo-root',
    timeoutMs: 8000,
    requiresConfirmation: false,
    cacheTtlMs: 15000,
    inputSchema: {},
    outputSummary: 'Branch, commit, dirty count, versão, features FMA, árvore preliminar e perfis locais de lab.',
    description: 'Consolida identidade, Git, FMA e estrutura preliminar observada do ExecutionInvestigation.',
  }),
  'dev:waves-status': op({
    id: 'dev:waves-status',
    capability: 'host-bridge/waves',
    effect: 'read',
    legacyMode: 'read',
    scope: 'repo-root',
    timeoutMs: 8000,
    requiresConfirmation: false,
    cacheTtlMs: 20000,
    inputSchema: {},
    outputSummary: 'Estado declarado vs observado vs verificado das Ondas 0–9.',
    description: 'Cruza o planejamento das ondas com evidências reais do repositório.',
  }),
  'dev:verify-fast': op({
    id: 'dev:verify-fast',
    capability: 'scripts/verify-all',
    effect: 'verify',
    legacyMode: 'verify',
    scope: 'repo-root',
    timeoutMs: 60000,
    requiresConfirmation: false,
    cacheTtlMs: 0,
    inputSchema: {},
    outputSummary: 'Resultado dos Quality Gates fast (QG-CFG, QG-ARCH, QG-CODE, QG-PORT, QG-SEC, QG-VER).',
    description: 'Executa verificação rápida oficial do repositório via verify-all.mjs.',
  }),
  'dev:governance-report': op({
    id: 'dev:governance-report',
    capability: 'tools/validation',
    effect: 'verify',
    legacyMode: 'verify',
    scope: 'repo-root',
    timeoutMs: 30000,
    requiresConfirmation: false,
    cacheTtlMs: 0,
    inputSchema: {},
    outputSummary: 'Cobertura de documentação inline, consistência, skills, scripts, QG-META e dívida baseline.',
    description: 'Executa o consolidado de governança documental, skills, scripts e metaverificação.',
  }),
});

/**
 * Retorna a especificação de uma operação registrada no catálogo.
 *
 * @param {string} action
 * @returns {OperationSpec|null}
 */
export function getOperationSpec(action) {
  return OPERATION_CATALOG[String(action || '')] || null;
}

/**
 * Verifica compatibilidade entre a versão de contrato informada e o catálogo atual.
 *
 * @param {string|null|undefined} version
 * @returns {{ compatible: boolean, negotiatedVersion: string|null, reason: string|null }}
 */
export function isContractVersionCompatible(version) {
  if (!version) {
    return { compatible: false, negotiatedVersion: null, reason: 'MISSING_CONTRACT_VERSION' };
  }
  const normalized = String(version).trim();
  if (SUPPORTED_CONTRACT_VERSIONS.includes(normalized)) {
    return { compatible: true, negotiatedVersion: normalized, reason: null };
  }
  return {
    compatible: false,
    negotiatedVersion: null,
    reason: `CONTRACT_VERSION_MISMATCH:${normalized}`,
  };
}
