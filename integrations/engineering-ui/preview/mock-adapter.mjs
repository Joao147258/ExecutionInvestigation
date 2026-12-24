/**
 * @fileoverview Adaptador simulado (Mock) para desenvolvimento, pré-visualização
 * independente em navegador e testes automatizados da Engineering UI.
 */

import { CONTRACT_VERSION, getOperationSpec } from '../contracts/operations.mjs';
import { mergeWaveObservations, WAVE_STATUS } from '../contracts/waves.mjs';

/**
 * Cria um adaptador simulado configurável por cenário (`ready`, `degraded`,
 * `unavailable`, `contract-mismatch`, `mutation-error`).
 *
 * @param {{ scenario?: 'ready'|'degraded'|'unavailable'|'contract-mismatch'|'mutation-error', delayMs?: number }} [options]
 * @returns {import('../contracts/operations.mjs').EngineeringAdapter}
 */
export function createMockAdapter(options = {}) {
  let scenario = options.scenario || 'ready';
  const delayMs = Number(options.delayMs || 0);

  function setScenario(nextScenario) {
    scenario = nextScenario;
  }

  async function invoke(action, params = {}, invokeOpts = {}) {
    if (delayMs > 0) {
      await new Promise((r) => setTimeout(r, delayMs));
    }
    const spec = getOperationSpec(action);
    const nowIso = new Date().toISOString();

    if (!spec) {
      return { ok: false, blocked: true, schemaVersion: CONTRACT_VERSION, contractVersion: CONTRACT_VERSION, error: `ACTION_NOT_ALLOWED:${action}` };
    }
    if (scenario === 'unavailable') {
      return {
        ok: false,
        unavailable: true,
        schemaVersion: CONTRACT_VERSION,
        contractVersion: CONTRACT_VERSION,
        error: 'Serviço simulado indisponível (cenário unavailable).',
      };
    }
    if (scenario === 'contract-mismatch') {
      return {
        ok: false,
        blocked: true,
        schemaVersion: '9.0',
        contractVersion: '9.0',
        bridgeVersion: '0.9.0',
        error: 'CONTRACT_VERSION_MISMATCH:9.0',
      };
    }
    if (spec.requiresConfirmation && !invokeOpts.confirmed) {
      return { ok: false, blocked: true, schemaVersion: CONTRACT_VERSION, contractVersion: CONTRACT_VERSION, error: `CONFIRMATION_REQUIRED:${action}` };
    }
    if (scenario === 'mutation-error' && (spec.effect === 'mutate' || spec.effect === 'destructive')) {
      return {
        ok: false,
        schemaVersion: CONTRACT_VERSION,
        contractVersion: CONTRACT_VERSION,
        bridgeVersion: '0.3.0-mock',
        action,
        effect: spec.effect,
        exitCode: 1,
        error: 'RESULT_EXPORT_REQUIRED_BEFORE_REMOVAL (simulado)',
      };
    }

    const dataByAction = {
      'dev:project-baseline': {
        name: 'execution-investigation',
        version: '0.4.0',
        platform: 'linux (x64)',
        nodeVersion: 'v24.18.0',
        git: { branch: 'fix/ambiente-isolamento', commitShort: '5e3be74', dirty: true, changedCount: 12 },
        fma: {
          profile: 'cli-distribution-tooling',
          app: ['bin', 'scripts', 'integrations/docker-desktop-extension'],
          platform: ['tools/platform'],
          features: ['execution-history', 'machine', 'projects', 'investigation', 'sandbox', 'labs', 'launcher', 'engineering-ui'],
        },
        localLabProfiles: [
          { name: 'operacao-limite-dev', template: 'single-repo-development', paramsFile: '.local/laboratories/operacao-limite-dev/parameters.json' },
        ],
        treeNodes: [
          { path: 'bin', layer: 'app', role: 'CLI entrypoints', gitDirty: true },
          { path: 'tools/platform', layer: 'platform', role: 'Primitivas transversais', gitDirty: true },
          { path: 'tools/labs', layer: 'features', role: 'Laboratórios e LCP/LRP', gitDirty: true },
          { path: 'tools/sandbox', layer: 'features', role: 'Isolamento SBX', gitDirty: true },
          { path: 'integrations/engineering-ui', layer: 'features', role: 'UI compartilhada', gitDirty: true },
          { path: 'integrations/docker-desktop-extension', layer: 'app', role: 'Extensão Docker Desktop', gitDirty: true },
        ],
      },
      'dev:waves-status': {
        waves: mergeWaveObservations(undefined, {
          'wave-0': { status: WAVE_STATUS.IN_PROGRESS, observedChanges: ['operacao-limite-dev preparado'], pending: ['Capturar inventário baseline final'] },
          'wave-8': { status: WAVE_STATUS.IN_PROGRESS, observedChanges: ['Engineering UI desacoplada'], pending: ['Homologação completa'] },
        }),
      },
      'dev:verify-fast': {
        status: scenario === 'degraded' ? 'FAIL' : 'PASS',
        ok: scenario !== 'degraded',
        profile: 'fast',
        summary: { PASS: scenario === 'degraded' ? 5 : 6, FAIL: scenario === 'degraded' ? 1 : 0 },
        gates: {
          'QG-CFG': { status: 'PASS', ok: true },
          'QG-ARCH': { status: 'PASS', ok: true },
          'QG-CODE': { status: 'PASS', ok: true },
          'QG-PORT': { status: 'PASS', ok: true },
          'QG-SEC': { status: scenario === 'degraded' ? 'FAIL' : 'PASS', ok: scenario !== 'degraded' },
          'QG-VER': { status: 'PASS', ok: true },
        },
      },
      'dev:governance-report': {
        status: 'PASS',
        ok: true,
        gates: {
          'QG-INLINE': { status: 'PASS', ok: true, coverage: { coverageRatio: 0.92, documentedEntities: 46, totalEntities: 50 }, debtCount: 4 },
          'QG-DOCS-CONSISTENCY': { status: 'PASS', ok: true, coverage: { moduleCoverageRatio: 1 } },
          'QG-SKILL': { status: 'PASS', ok: true, coverage: { validSkills: 15, totalSkills: 15 } },
          'QG-SCRIPT': { status: 'PASS', ok: true, coverage: { totalScripts: 24, checkedJs: 23, checkedSh: 1 }, debtCount: 0 },
          'QG-META': { status: 'PASS', ok: true, coverage: { totalMutations: 9, passedMutations: 9, failedMutations: 0 } },
        },
      },
      'host:inventory': {
        data: {
          os: { platform: 'linux', release: '6.8.0', arch: 'x64' },
          runtimes: {
            node: { present: true, version: 'v24.18.0' },
            git: { present: true, version: '2.43.0' },
            docker: { present: true, version: '29.9.3' },
            sbx: { present: true, version: '0.57.0' },
          },
        },
      },
      'host:doctor': { status: 'PASS', warnings: [], errors: [] },
      'sandbox:doctor': {
        operationalState: scenario === 'degraded' ? 'BLOCKED' : 'READY',
        version: '0.57.0',
        kvm: { present: true, readable: true, writable: true },
        dockerContexts: [{ name: 'default', current: true }],
        auth: { authenticated: scenario !== 'degraded' },
      },
      'sandbox:status': { ok: true, status: 'RUNNING' },
      'sandbox:logs': { logs: '[mock-sandboxd] daemon healthy\n[mock-sandboxd] operacao-limite-dev ready' },
      'lab:doctor': { ok: true, status: 'PASS' },
      'lab:list': {
        sandboxes: [
          { name: 'operacao-limite-dev', status: 'running', agent: 'antigravity' },
          { name: 'external-sbx-demo', status: 'stopped', agent: 'shell' },
        ],
        provisionerStates: [
          { labId: 'operacao-limite-dev', templateId: 'single-repo-development', agent: 'antigravity', status: 'running' },
        ],
      },
      'lab:templates': {
        templates: [
          { id: 'single-repo-development', name: 'Single Repository Development Laboratory', validJson: true },
          { id: 'multi-project-merge', name: 'Laboratório Multi-Projeto com Merge Experimental', validJson: true },
        ],
      },
      'lab:plan': {
        ok: true,
        status: 'READY',
        effective: { name: params.name || 'operacao-limite-dev', template: params.template || 'single-repo-development' },
        steps: [
          { step: 'Resolver parâmetros', status: 'OK', detail: params.paramsFile || 'inline' },
          { step: 'Preparar LCP mínimo', status: 'OK', detail: 'context-package' },
        ],
      },
      'lab:inspect': {
        detail: {
          labId: params.name || 'operacao-limite-dev',
          templateId: 'single-repo-development',
          status: 'running',
          agent: 'antigravity',
          branch: 'fix/ambiente-isolamento',
          validationProfile: 'execution-investigation',
          configurationProfiles: ['isolated-agent', 'development'],
          commandLocalProfiles: ['core', 'antigravity', 'execution-investigation'],
          repositories: [{ id: 'primary-core', role: 'primary', ref: 'fix/ambiente-isolamento', destSubdir: 'primary-core' }],
          lcp: { status: 'CAPTURED' },
          lrp: { exported: false },
          resources: { cpus: 4, memory: '6g' },
          networkPolicy: { mode: 'balanced', denyHosts: [] },
        },
      },
      'lab:processes': { processes: [{ pid: 101, cmd: 'node bin/dev-base.mjs', status: 'running' }] },
      'lab:containers': { containers: [{ id: 'c1', name: 'sbx-core', image: 'node:24', status: 'running' }] },
      'lab:logs': { logs: `[mock-lab:${params.name || 'operacao-limite-dev'}] environment initialized` },
      'lab:verify': { status: 'PASS', ok: true, results: [{ id: 'unit-tests', status: 'PASS', exitCode: 0 }] },
      'lab:open': { ok: true, status: 'PASS', command: `sbx exec ${params.name || 'operacao-limite-dev'} -- agy` },
      'lab:compare': {
        ok: true,
        hasRegressions: false,
        regressions: [],
        host: { branch: 'fix/ambiente-isolamento' },
        lab: { branch: 'fix/ambiente-isolamento' },
      },
      'projects:list': {
        projects: [
          { id: 'execution-investigation', name: 'ExecutionInvestigation', environment: 'host', branch: 'fix/ambiente-isolamento', dirty: true, status: 'active', path: '.' },
          { id: 'operacao-limite-lab', name: 'Operação Limite (Lab)', environment: 'lab', branch: 'fix/ambiente-isolamento', dirty: false, status: 'active', path: '.' },
        ],
      },
      'projects:doctor': { ok: true, status: 'PASS', checks: [{ id: 'fma-boundaries', status: 'PASS', exitCode: 0 }] },
      'lab:requirements': {
        coverage: {
          items: [
            { id: 'RF-01', type: 'RF', title: 'Isolamento de ambiente SBX', status: 'PASS', linkedVerifiers: ['sandbox:doctor'] },
          ],
        },
      },
      'lab:executions': {
        sessions: [
          { conversationId: 'eecd7e7d-mock', projectIdentifier: 'execution-investigation', environment: 'host', isAuxiliary: false, status: 'COMPLETED', turnsCount: 6 },
          { conversationId: 'a1b2c3d4-mock', projectIdentifier: 'operacao-limite-dev', environment: 'ambiente', isAuxiliary: true, status: 'RUNNING', turnsCount: 2 },
        ],
      },
      'lab:experiments': {
        experiments: [
          { id: 'exp-mock-01', model: 'neon', agent: 'antigravity', environment: 'lab', metrics: { inputTokens: 4200 }, cost: { amount: 0, estimated: true } },
        ],
      },
    };

    return {
      ok: true,
      schemaVersion: CONTRACT_VERSION,
      contractVersion: CONTRACT_VERSION,
      bridgeVersion: '0.3.0-mock',
      action,
      effect: spec.effect,
      mode: spec.legacyMode,
      exitCode: 0,
      truncated: false,
      timestamp: nowIso,
      data: dataByAction[action] || { action, params, ok: true },
      error: null,
    };
  }

  return {
    id: 'mock',
    environment: 'mock',
    clientContractVersion: CONTRACT_VERSION,
    setScenario,
    invoke,
  };
}
