/**
 * @fileoverview Bootstrap da pré-visualização independente da Engineering UI no navegador.
 * Demonstra os componentes compartilhados funcionando fora do Docker Desktop com `mock-adapter.mjs`.
 */

import {
  clearConfirmation,
  createEngineeringController,
  escapeHtml,
  renderActiveSection,
  requestConfirmation,
  selectLab,
  selectTreeNode,
  selectWave,
  setEnvironmentFilter,
  setExecutionFilter,
  setLabPlanForm,
  setStructureFilter,
  toggleHelpDrawer,
  UI_SECTIONS,
} from '../index.mjs';
import { createMockAdapter } from './mock-adapter.mjs';

const adapter = createMockAdapter({ scenario: 'ready', delayMs: 40 });

function render(state) {
  const navEl = document.getElementById('nav-links');
  if (navEl) {
    navEl.innerHTML = UI_SECTIONS.map(
      (s) => `<button type="button" class="nav-btn ${state.activeSection === s.id ? 'active' : ''}" data-section="${s.id}">${escapeHtml(s.label)}</button>`,
    ).join('');
  }

  const mainEl = document.getElementById('main-content');
  if (mainEl) mainEl.innerHTML = renderActiveSection(state);

  const mutEl = document.getElementById('mutation-banner');
  if (mutEl) {
    if (state.mutationFeedback) {
      mutEl.className = `feedback-banner ${state.mutationFeedback.ok ? 'ok' : 'err'}`;
      mutEl.textContent = state.mutationFeedback.message;
    } else {
      mutEl.className = 'feedback-banner hidden';
    }
  }

  const errEl = document.getElementById('error-banner');
  if (errEl) {
    if (state.error) {
      errEl.classList.remove('hidden');
      errEl.innerHTML = `<strong>Erro:</strong> ${escapeHtml(state.error.message)}${state.error.recoveryHint ? `<div class="muted">${escapeHtml(state.error.recoveryHint)}</div>` : ''}`;
    } else {
      errEl.classList.add('hidden');
    }
  }

  const loadEl = document.getElementById('loading-indicator');
  if (loadEl) loadEl.classList.toggle('hidden', !state.loading);

  const updEl = document.getElementById('last-updated');
  if (updEl) updEl.textContent = state.lastUpdatedAt ? `Atualizado: ${state.lastUpdatedAt}` : 'Nunca atualizado';

  const modalEl = document.getElementById('confirm-modal');
  const confirmText = document.getElementById('confirm-text');
  if (modalEl && confirmText) {
    if (state.pendingConfirmation) {
      confirmText.textContent = state.pendingConfirmation.label;
      modalEl.classList.remove('hidden');
    } else {
      modalEl.classList.add('hidden');
    }
  }
}

const controller = createEngineeringController({ adapter, onStateChange: render });

document.addEventListener('click', async (ev) => {
  const secBtn = ev.target.closest('[data-section],[data-nav]');
  if (secBtn) {
    await controller.navigateTo(secBtn.getAttribute('data-section') || secBtn.getAttribute('data-nav'));
    return;
  }
  const waveBtn = ev.target.closest('[data-select-wave]');
  if (waveBtn) {
    controller.update((st) => selectWave(st, waveBtn.getAttribute('data-select-wave')));
    return;
  }
  const treeBtn = ev.target.closest('[data-select-tree]');
  if (treeBtn) {
    controller.update((st) => selectTreeNode(st, treeBtn.getAttribute('data-select-tree')));
    return;
  }
  const selLab = ev.target.closest('[data-select-lab]');
  if (selLab) {
    const id = selLab.getAttribute('data-select-lab');
    controller.update((st) => selectLab(st, id, 'resumo'));
    await controller.inspectLab(id);
    return;
  }
  const labTab = ev.target.closest('[data-lab-tab]');
  if (labTab) {
    controller.update((st) => selectLab(st, st.selectedLabId, labTab.getAttribute('data-lab-tab')));
    return;
  }
  const runOpBtn = ev.target.closest('[data-run-op]');
  if (runOpBtn) {
    const op = runOpBtn.getAttribute('data-run-op');
    const dataKey = op === 'dev:verify-fast' ? 'devVerifyFast' : op === 'dev:governance-report' ? 'devGovernance' : null;
    await controller.invokeOperation(op, {}, { dataKey, force: true });
    return;
  }
  const confBtn = ev.target.closest('[data-confirm-action]');
  if (confBtn) {
    const action = confBtn.getAttribute('data-confirm-action');
    const lab = confBtn.getAttribute('data-lab');
    controller.update((st) => requestConfirmation(st, { action, label: `Confirma executar "${action}" em "${lab}"?`, params: { name: lab } }));
    return;
  }
  if (ev.target.id === 'btn-plan-lab-form') {
    const f = controller.getState().labPlanForm;
    const res = await controller.invokeOperation('lab:plan', f, { force: true });
    controller.update((st) => ({ ...st, data: { ...st.data, labPlan: res.data || res } }));
    return;
  }
  if (ev.target.id === 'btn-create-lab-form') {
    const f = controller.getState().labPlanForm;
    controller.update((st) => requestConfirmation(st, { action: 'lab:create', label: `Confirma criar laboratório "${f.name}"?`, params: f }));
    return;
  }
  if (ev.target.id === 'btn-toggle-help') {
    controller.update((st) => toggleHelpDrawer(st));
    return;
  }
  if (ev.target.id === 'btn-close-help') {
    controller.update((st) => toggleHelpDrawer(st, false));
  }
});

document.addEventListener('input', (ev) => {
  if (ev.target.id === 'exec-filter-project') {
    controller.update((st) => setExecutionFilter(st, { project: ev.target.value }));
  } else if (ev.target.id === 'structure-filter-query') {
    controller.update((st) => setStructureFilter(st, { query: ev.target.value }));
  } else if (ev.target.id === 'lab-form-name') {
    controller.update((st) => setLabPlanForm(st, { name: ev.target.value }));
  }
});

document.addEventListener('change', (ev) => {
  if (ev.target.id === 'preview-scenario') {
    adapter.setScenario(ev.target.value);
    controller.loadSection(controller.getState().activeSection, { force: true });
  } else if (ev.target.id === 'env-filter') {
    controller.update((st) => setEnvironmentFilter(st, ev.target.value));
  } else if (ev.target.id === 'exec-filter-env') {
    controller.update((st) => setExecutionFilter(st, { environment: ev.target.value }));
  } else if (ev.target.id === 'exec-filter-status') {
    controller.update((st) => setExecutionFilter(st, { status: ev.target.value }));
  } else if (ev.target.id === 'structure-filter-layer') {
    controller.update((st) => setStructureFilter(st, { layer: ev.target.value }));
  } else if (ev.target.id === 'lab-form-template') {
    controller.update((st) => setLabPlanForm(st, { template: ev.target.value }));
  } else if (ev.target.id === 'lab-form-params-file') {
    controller.update((st) => setLabPlanForm(st, { paramsFile: ev.target.value }));
  }
});

document.getElementById('btn-refresh')?.addEventListener('click', () => controller.loadSection(controller.getState().activeSection, { force: true }));
document.getElementById('btn-confirm-no')?.addEventListener('click', () => controller.update((st) => clearConfirmation(st)));
document.getElementById('btn-confirm-yes')?.addEventListener('click', () => controller.executeConfirmedOperation());

render(controller.getState());
controller.loadSection('overview');
