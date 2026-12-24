/**
 * @fileoverview Testes dos contratos v0.2.0 da extensão Docker Desktop,
 * requisitos, comparação de ambientes, experimentos, execuções e UI modular.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  ALLOWED_ACTIONS,
  BRIDGE_VERSION,
  buildAllowedHostInvocation,
  CONTRACT_VERSION,
  invokeExtensionAction,
} from '../../integrations/docker-desktop-extension/host-bridge.mjs';
import {
  escapeHtml,
  renderActiveSection,
} from '../../integrations/docker-desktop-extension/ui/renderers.js';
import {
  clearConfirmation,
  createInitialUiState,
  partitionSandboxes,
  requestConfirmation,
  selectLab,
  setActiveSection,
  setEnvironmentFilter,
  setError,
  setLoading,
  UI_SECTIONS,
} from '../../integrations/docker-desktop-extension/ui/state.js';
import {
  buildSanitizedValidationEvidence,
  compareProjectEnvironments,
  evaluateComparability,
  evaluateRequirementsCoverage,
  listExecutionSummaries,
  listExperiments,
  loadProjectRequirements,
  saveExperimentRecord,
  validateExperimentRecord,
} from '../../tools/labs/index.mjs';

test('host-bridge v0.2.0 enforces allowlist, confirmation on mutating ops, output cap, and timeout', () => {
  assert.equal(CONTRACT_VERSION, '2.0');
  assert.equal(BRIDGE_VERSION, '0.3.0');
  assert.equal(Object.keys(ALLOWED_ACTIONS).length, 29);

  assert.equal(buildAllowedHostInvocation({ action: 'arbitrary:cmd' }).blocked, true);
  assert.equal(buildAllowedHostInvocation({ action: 'lab:start', params: { name: 'sbx-1' } }).blocked, true);
  assert.equal(buildAllowedHostInvocation({ action: 'lab:stop', params: { name: 'sbx-1' } }).blocked, true);
  assert.equal(buildAllowedHostInvocation({ action: 'lab:create', params: { template: 'multi-project-merge', name: 'x1' } }).blocked, true);
  assert.equal(buildAllowedHostInvocation({ action: 'lab:rm', params: { name: 'x1' } }).blocked, true);
  assert.equal(buildAllowedHostInvocation({ action: 'lab:verify', params: { name: 'bad;id' } }).blocked, true);
  assert.equal(buildAllowedHostInvocation({ action: 'projects:doctor', params: { target: '../escape' } }).blocked, true);

  const okVerify = buildAllowedHostInvocation({
    action: 'lab:verify',
    params: { name: 'lab-poc', template: 'multi-project-merge' },
  });
  assert.equal(okVerify.ok, true);
  assert.equal(okVerify.effect, 'verify');
  assert.equal(okVerify.mode, 'verify');

  const okStart = buildAllowedHostInvocation({
    action: 'lab:start',
    params: { name: 'lab-poc' },
    confirmed: true,
  });
  assert.equal(okStart.ok, true);
  assert.equal(okStart.mode, 'mutate');

  const capped = invokeExtensionAction(
    { action: 'host:inventory' },
    {
      maxOutputBytes: 64,
      runCmd: () => ({ status: 0, stdout: 'x'.repeat(200), stderr: '' }),
    },
  );
  assert.equal(capped.truncated, true);
  assert.equal(capped.schemaVersion, '2.0');
  assert.equal(capped.bridgeVersion, '0.3.0');

  const timedOut = invokeExtensionAction(
    { action: 'host:inventory' },
    { runCmd: () => ({ status: null, stdout: '', stderr: '', timedOut: true }) },
  );
  assert.equal(timedOut.ok, false);
  assert.equal(timedOut.error, 'COMMAND_TIMEOUT');
});

test('requirements.mjs handles optional requirements, requires explicit linkage, and sanitizes evidence', () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'ie-req-'));
  try {
    const absent = loadProjectRequirements(base);
    assert.equal(absent.ok, true);
    assert.equal(absent.present, false);

    fs.writeFileSync(
      path.join(base, 'requirements.json'),
      JSON.stringify({
        requirements: [
          { id: 'RF-01', type: 'RF', title: 'Login', linkedVerifiers: ['unit-tests'] },
          { id: 'RF-02', type: 'RF', title: 'Sem vinculo' },
        ],
      }),
    );
    const loaded = loadProjectRequirements(base);
    assert.equal(loaded.present, true);

    const evalRes = evaluateRequirementsCoverage({
      requirements: loaded.requirements,
      validationResults: [{ id: 'unit-tests', ok: true, status: 'PASS', exitCode: 0 }],
      commit: 'abc123',
      environment: 'lab',
    });
    assert.equal(evalRes.passed, 1);
    assert.equal(evalRes.unlinked, 1);
    assert.equal(evalRes.items[1].explicitEvidence, false);

    const ev = buildSanitizedValidationEvidence({
      project: 'demo',
      environment: 'lab',
      commit: 'abc123',
      validationResults: [{ id: 'unit-tests', status: 'PASS', exitCode: 0 }],
      requirementsEvaluation: evalRes,
    });
    assert.equal(ev.kind, 'validation-evidence');
    assert.equal(ev.requirements.unlinked, 1);
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('comparison.mjs matches by explicit ID and detects validation regressions', () => {
  const mismatch = compareProjectEnvironments({
    hostProject: { projectId: 'proj-a' },
    labProject: { projectId: 'proj-b' },
  });
  assert.equal(mismatch.ok, false);
  assert.equal(mismatch.reason, 'EXPLICIT_PROJECT_ID_MISMATCH');

  const cmp = compareProjectEnvironments({
    hostProject: { projectId: 'proj-a', branch: 'main', commit: '111' },
    labProject: { projectId: 'proj-a', branch: 'exp/merge', commit: '222', modifiedFiles: ['src/index.mjs'] },
    hostValidations: [{ id: 'unit', status: 'PASS' }],
    labValidations: [{ id: 'unit', status: 'FAIL' }],
    hostRequirements: { passed: 2, total: 2 },
    labRequirements: { passed: 1, total: 2 },
  });
  assert.equal(cmp.ok, true);
  assert.equal(cmp.hasRegressions, true);
  assert.equal(cmp.regressions.length, 2);
});

test('experiments.mjs validates schema, persists 0o600, requires estimated cost source, and checks comparability', () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'ie-exp-'));
  try {
    const badCost = validateExperimentRecord({
      schemaVersion: '1.0',
      id: 'exp-1',
      objective: 'Test',
      task: 't1',
      project: 'p1',
      environment: 'lab',
      baseRef: 'main',
      acceptanceCriteria: ['tests pass'],
      model: 'm1',
      provider: 'local',
      agent: 'antigravity',
      cost: { amount: 0.01, estimated: true },
    });
    assert.equal(badCost.ok, false);
    assert.ok(badCost.errors.includes('ESTIMATED_COST_SOURCE_AND_DATE_REQUIRED'));

    const expA = {
      schemaVersion: '1.0',
      id: 'exp-a',
      objective: 'Compare',
      task: 't1',
      project: 'p1',
      environment: 'lab',
      baseRef: 'main',
      acceptanceCriteria: ['tests pass'],
      model: 'qwen2.5-coder:3b',
      provider: 'ollama',
      agent: 'shell',
      metrics: { inputTokens: 1200 },
      cost: { amount: 0, estimated: true, source: 'local-cpu', referenceDate: '2026-12-23' },
    };
    const expB = { ...expA, id: 'exp-b', model: 'neon', provider: 'cloud', environment: 'host' };

    const saved = saveExperimentRecord(base, expA);
    assert.equal(saved.ok, true);
    assert.equal(fs.statSync(saved.path).mode & 0o777, 0o600);
    assert.equal(listExperiments(base).length, 1);

    const cmp = evaluateComparability(expA, expB);
    assert.equal(cmp.comparable, true);
    assert.ok(cmp.warnings.includes('DIFFERENT_ENVIRONMENT'));

    const diffTask = evaluateComparability(expA, { ...expB, task: 't2' });
    assert.equal(diffTask.comparable, false);
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('executions-summary.mjs returns metadata only without raw transcripts', () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'ie-execsum-'));
  try {
    const res = listExecutionSummaries({ providerSourceRoot: base });
    assert.equal(res.ok, true);
    assert.equal(res.transcriptContentIncluded, false);
    assert.deepEqual(res.sessions, []);
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('UI state and renderers cover 13 sections, managed vs external labs, escaping, UNAVAILABLE, and confirmation', () => {
  assert.equal(UI_SECTIONS.length, 13);
  let st = createInitialUiState();
  st = setEnvironmentFilter(st, 'lab');
  st = setLoading(st, 'overview', true);
  st = setError(st, '<script>alert(1)</script>', 'Execute sbx login');
  assert.equal(st.error.recoveryHint, 'Execute sbx login');
  assert.equal(escapeHtml('<script>'), '&lt;script&gt;');

  const part = partitionSandboxes({
    sandboxes: [{ name: 'managed-1', status: 'running' }, { name: 'ext-sbx', status: 'stopped' }],
    provisionerStates: [{ labId: 'managed-1', templateId: 'multi-project-merge', agent: 'antigravity' }],
  });
  assert.equal(part.managed.length, 1);
  assert.equal(part.external.length, 1);

  st.data.labs = {
    sandboxes: [{ name: 'managed-1', status: 'running' }, { name: 'ext-sbx', status: 'stopped' }],
    provisionerStates: [{ labId: 'managed-1', templateId: 'multi-project-merge', agent: 'antigravity' }],
  };
  st = selectLab(st, 'managed-1', 'processos');

  for (const sec of UI_SECTIONS) {
    st = setActiveSection(st, sec.id);
    const html = renderActiveSection(st);
    assert.ok(html.length > 20, `Section ${sec.id} rendered empty`);
  }

  st = setActiveSection(st, 'overview');
  assert.ok(renderActiveSection(st).includes('UNAVAILABLE'));

  st = requestConfirmation(st, { action: 'lab:rm', label: 'Remover?', params: { name: 'managed-1' } });
  assert.equal(st.pendingConfirmation.action, 'lab:rm');
  st = clearConfirmation(st);
  assert.equal(st.pendingConfirmation, null);
});
