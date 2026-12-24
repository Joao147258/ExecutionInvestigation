/**
 * @fileoverview Renderizadores das 13 seções e 12 abas de detalhe da Engineering UI (`v0.3.0`).
 *
 * Princípios:
 * - Visualizações específicas e legíveis em vez de dumps brutos de JSON.
 * - Dados ausentes sinalizados explicitamente como `UNAVAILABLE` ou `PLANEJADA`.
 * - Filtros (`environmentFilter`, `executionFilter`, `structureFilter`) aplicados de fato.
 */

import {
  badge,
  escapeHtml,
  renderContextualHelpDrawer,
  renderEvidenceViewer,
  renderJsonToggle,
  renderOperationPlan,
  renderOperationTimeline,
  renderQualityGateStatus,
  renderTreeViewer,
  renderValidationResult,
  renderWaveTable,
  statusKind,
  valOrUnavailable,
} from '../components/primitives.mjs';
import { SECTION_DOCS } from '../contracts/docs-registry.mjs';
import { mergeWaveObservations } from '../contracts/waves.mjs';
import { LAB_DETAIL_TABS, partitionSandboxes } from '../state/store.mjs';

function renderSectionHeader(sectionId, title, subtitle) {
  return `
    <div class="section-header">
      <div>
        <h2>${escapeHtml(title)}</h2>
        ${subtitle ? `<p class="muted">${escapeHtml(subtitle)}</p>` : ''}
      </div>
      <div class="actions">
        <button type="button" id="btn-toggle-help" class="btn-secondary" data-help-section="${escapeHtml(sectionId)}">Ajuda contextual</button>
      </div>
    </div>
  `;
}

export function renderOverview(state) {
  const baseline = state.data.devBaseline;
  const sbx = state.data.sandboxDoctor;
  const host = state.data.hostInventory?.data || state.data.hostInventory;
  const { managed, external } = partitionSandboxes(state.data.labs);
  const allLabs = state.environmentFilter === 'host' ? [] : [...managed, ...external];
  const rawProjects = state.data.projects?.data?.projects || state.data.projects?.projects || [];
  const projects = state.environmentFilter === 'lab'
    ? rawProjects.filter((p) => p.environment === 'lab')
    : rawProjects;
  const valRes = state.data.validations || state.data.devVerifyFast;

  return `
    ${renderSectionHeader('overview', 'Visão Geral', 'Consolidado operacional do ExecutionInvestigation e ambientes isolados')}
    <div class="kpi-grid">
      <div class="card kpi" data-nav="development">
        <div class="kpi-label">Projeto &amp; Baseline</div>
        <div class="kpi-val">${valOrUnavailable(baseline?.name)} ${baseline?.version ? `v${escapeHtml(baseline.version)}` : ''}</div>
        <div class="kpi-sub">Branch: ${valOrUnavailable(baseline?.git?.branch)} · ${baseline?.git?.dirty ? 'Modificado' : 'Limpo'}</div>
      </div>
      <div class="card kpi" data-nav="host">
        <div class="kpi-label">Ambiente Principal</div>
        <div class="kpi-val">${valOrUnavailable(host?.os?.platform ? `${host.os.platform} (${host.os.arch})` : baseline?.platform)}</div>
        <div class="kpi-sub">Node ${valOrUnavailable(host?.runtimes?.node?.version || baseline?.nodeVersion)}</div>
      </div>
      <div class="card kpi" data-nav="diagnostics">
        <div class="kpi-label">SBX &amp; Daemon</div>
        <div class="kpi-val">${badge(sbx?.operationalState || 'UNAVAILABLE', statusKind(sbx?.operationalState))}</div>
        <div class="kpi-sub">Auth: ${sbx?.auth?.authenticated ? 'OK' : 'Pendente/Indisponível'}</div>
      </div>
      <div class="card kpi" data-nav="labs">
        <div class="kpi-label">Laboratórios</div>
        <div class="kpi-val">${state.environmentFilter === 'host' ? 'Filtrado (Host)' : `${managed.length} gerenciados · ${external.length} externos`}</div>
        <div class="kpi-sub">Ativos: ${allLabs.filter((x) => x.status === 'running').length}</div>
      </div>
      <div class="card kpi" data-nav="projects">
        <div class="kpi-label">Projetos Conhecidos</div>
        <div class="kpi-val">${projects.length}</div>
        <div class="kpi-sub">Filtro: ${escapeHtml(state.environmentFilter)}</div>
      </div>
      <div class="card kpi" data-nav="validations">
        <div class="kpi-label">Última Validação</div>
        <div class="kpi-val">${badge(valRes?.status || 'NOT_RUN', statusKind(valRes?.status))}</div>
        <div class="kpi-sub">Contrato ponte: ${escapeHtml(state.contractStatus?.contractVersion || 'pendente')}</div>
      </div>
    </div>
    <section class="card">
      <h3>Atividade Recente da Ponte</h3>
      ${renderOperationTimeline(state.operationLog)}
    </section>
  `;
}

export function renderDevelopment(state) {
  const baseline = state.data.devBaseline;
  const wavesData = state.data.devWaves;
  const waves = Array.isArray(wavesData?.waves) ? wavesData.waves : mergeWaveObservations();
  const selectedWave = waves.find((w) => w.id === state.selectedWaveId) || waves[0];
  const verifyFast = state.data.devVerifyFast;
  const localLabs = Array.isArray(baseline?.localLabProfiles) ? baseline.localLabProfiles : [];

  return `
    ${renderSectionHeader('development', 'Central de Desenvolvimento', 'Acompanhamento da nova versão com fontes reais do repositório')}
    <div class="grid-2">
      <section class="card">
        <h3>1. Projeto &amp; Baseline Observada</h3>
        <ul class="kv-list">
          <li><span>Repositório:</span> <strong>${valOrUnavailable(baseline?.name)}</strong></li>
          <li><span>Versão declarada:</span> <strong>${valOrUnavailable(baseline?.version)}</strong></li>
          <li><span>Branch atual:</span> <code>${valOrUnavailable(baseline?.git?.branch)}</code></li>
          <li><span>Commit HEAD:</span> <code>${valOrUnavailable(baseline?.git?.commitShort)}</code></li>
          <li><span>Estado Git:</span> ${baseline?.git ? badge(baseline.git.dirty ? `MODIFICADO (${baseline.git.changedCount})` : 'LIMPO', baseline.git.dirty ? 'warn' : 'ok') : badge('UNAVAILABLE', 'neutral')}</li>
          <li><span>Features FMA:</span> <strong>${baseline?.fma?.features?.length ?? 0}</strong></li>
          <li><span>Perfis locais de lab:</span> <strong>${localLabs.map((l) => l.name).join(', ') || 'Nenhum detectado'}</strong></li>
        </ul>
      </section>
      <section class="card">
        <div class="card-head">
          <h3>2. Validação Rápida (Quality Gates)</h3>
          <button type="button" data-run-op="dev:verify-fast">Executar verify:fast</button>
        </div>
        ${verifyFast ? renderQualityGateStatus(verifyFast.gates) : '<div class="muted">Clique em "Executar verify:fast" para validar QG-CFG, QG-ARCH, QG-CODE, QG-PORT, QG-SEC e QG-VER.</div>'}
      </section>
    </div>

    <section class="card">
      <h3>3. Ondas da Nova Versão (Planejado vs Observado vs Verificado)</h3>
      ${renderWaveTable(waves, selectedWave?.id)}
    </section>

    ${selectedWave ? `
      <section class="card">
        <h3>Detalhe da Onda: ${escapeHtml(selectedWave.title)}</h3>
        <p>${escapeHtml(selectedWave.objective)}</p>
        <div class="grid-2">
          <div>
            <h4>Escopo &amp; Dependências</h4>
            <ul class="kv-list">
              <li><span>Escopo:</span> <code>${escapeHtml((selectedWave.scope || []).join(', '))}</code></li>
              <li><span>Dependências:</span> <code>${escapeHtml((selectedWave.dependencies || []).join(', ') || 'Nenhuma')}</code></li>
              <li><span>Verificações exigidas:</span> <code>${escapeHtml((selectedWave.requiredVerifications || []).join(' | '))}</code></li>
            </ul>
          </div>
          <div>
            <h4>Evidências &amp; Pendências</h4>
            <ul class="kv-list">
              <li><span>Evidências:</span> <span>${escapeHtml((selectedWave.evidence || []).join('; ') || 'Nenhuma evidência de execução registrada')}</span></li>
              <li><span>Divergências:</span> <span>${escapeHtml((selectedWave.divergences || []).join('; ') || 'Nenhuma')}</span></li>
              <li><span>Pendências:</span> <span>${escapeHtml((selectedWave.pending || []).join('; ') || 'Nenhuma')}</span></li>
            </ul>
          </div>
        </div>
      </section>
    ` : ''}
  `;
}

export function renderHost(state) {
  const inv = state.data.hostInventory?.data || state.data.hostInventory;
  const doc = state.data.hostDoctor?.data || state.data.hostDoctor;
  const sbx = state.data.sandboxDoctor;
  const runtimes = inv?.runtimes || {};

  const rtRows = Object.entries(runtimes)
    .map(([name, info]) => `<tr><td>${escapeHtml(name)}</td><td>${badge(info?.present ? 'DISPONÍVEL' : 'AUSENTE', info?.present ? 'ok' : 'warn')}</td><td>${valOrUnavailable(info?.version)}</td></tr>`)
    .join('');

  return `
    ${renderSectionHeader('host', 'Ambiente Principal (Host)', 'Infraestrutura local, runtimes e higiene sanitizada')}
    <div class="grid-2">
      <section class="card">
        <h3>Infraestrutura do Host</h3>
        <ul class="kv-list">
          <li><span>SO / Arch:</span> <strong>${valOrUnavailable(inv?.os ? `${inv.os.platform} ${inv.os.release} (${inv.os.arch})` : null)}</strong></li>
          <li><span>/dev/kvm:</span> ${badge(sbx?.kvm?.present ? (sbx.kvm.readable && sbx.kvm.writable ? 'R/W OK' : 'SEM PERMISSÃO') : 'UNAVAILABLE', statusKind(sbx?.kvm?.readable ? 'READY' : 'BLOCKED'))}</li>
          <li><span>Contextos Docker:</span> ${escapeHtml((sbx?.dockerContexts || []).map((c) => `${c.name}${c.current ? '*' : ''}`).join(', ') || 'UNAVAILABLE')}</li>
          <li><span>SBX:</span> ${valOrUnavailable(sbx?.version)}</li>
        </ul>
      </section>
      <section class="card">
        <h3>Ferramentas de Desenvolvimento</h3>
        <table class="tbl"><thead><tr><th>Ferramenta</th><th>Estado</th><th>Versão</th></tr></thead><tbody>${rtRows || '<tr><td colspan="3" class="muted">Sem dados coletados.</td></tr>'}</tbody></table>
      </section>
      <section class="card span-2">
        <h3>Configurações Globais (.ambiente, .gemini, .agents)</h3>
        <p class="muted">Exibe apenas resultados sanitizados, sem expor conteúdos privados ou segredos.</p>
        ${renderEvidenceViewer('Host Doctor', [
          { label: 'Status geral', value: doc?.status || state.data.hostDoctor?.status || 'UNAVAILABLE' },
          { label: 'Avisos', value: (doc?.warnings || state.data.hostDoctor?.warnings || []).join(', ') || 'Nenhum' },
          { label: 'Erros', value: (doc?.errors || state.data.hostDoctor?.errors || []).join(', ') || 'Nenhum' },
        ])}
        ${renderJsonToggle('JSON técnico do Host Doctor', doc || { status: 'UNAVAILABLE' })}
      </section>
    </div>
  `;
}

function renderLabDetailBody(state) {
  const tab = state.activeLabTab;
  const det = state.data.labDetail?.detail || state.data.labDetail || {};
  const procs = state.data.labProcesses;
  const conts = state.data.labContainers;
  const logs = state.data.labLogs;
  const openRes = state.data.labOpen;

  switch (tab) {
    case 'resumo':
      return renderEvidenceViewer('Resumo do Laboratório', [
        { label: 'ID', value: det.labId || det.name || state.selectedLabId },
        { label: 'Template', value: det.templateId || 'UNAVAILABLE' },
        { label: 'Estado', value: det.status || 'UNKNOWN' },
        { label: 'Agente', value: det.agent || 'UNAVAILABLE' },
        { label: 'Branch / Ref', value: det.branch || det.baseRef || 'UNAVAILABLE' },
      ]);
    case 'projetos': {
      const repos = Array.isArray(det.repositories) ? det.repositories : [];
      if (repos.length === 0) return '<div class="muted">Nenhum repositório listado no detalhe atual do laboratório.</div>';
      return `<table class="tbl"><thead><tr><th>ID</th><th>Papel</th><th>Ref</th><th>Subdir</th></tr></thead><tbody>${repos.map((r) => `<tr><td><code>${escapeHtml(r.id)}</code></td><td>${escapeHtml(r.role)}</td><td><code>${escapeHtml(r.ref)}</code></td><td><code>${escapeHtml(r.destSubdir)}</code></td></tr>`).join('')}</tbody></table>`;
    }
    case 'config':
      return renderEvidenceViewer('Configuração Efetiva', [
        { label: 'Perfil de validação', value: det.validationProfile || 'UNAVAILABLE' },
        { label: 'Perfis de configuração', value: (det.configurationProfiles || []).join(', ') || 'UNAVAILABLE' },
        { label: 'CommandLocals', value: (det.commandLocalProfiles || []).join(', ') || 'UNAVAILABLE' },
      ]) + renderJsonToggle('Manifesto efetivo', det.effectiveConfig || det);
    case 'contexto':
      return renderEvidenceViewer('LCP / LRP e Contexto', [
        { label: 'LCP capturado', value: det.lcp?.status || (det.lcp ? 'PRESENTE' : 'UNAVAILABLE') },
        { label: 'LRP exportado', value: det.lrp?.exported ? 'SIM' : 'PENDENTE/UNAVAILABLE' },
        { label: 'Pendência de remoção', value: det.hasUnpreservedChanges ? 'Alterações não preservadas' : 'Nenhuma registrada' },
      ]);
    case 'processos': {
      const list = procs?.processes || procs?.data?.processes || [];
      if (!list.length) return `<div class="muted">Nenhum processo retornado para este laboratório.</div>${renderJsonToggle('Saída bruta de processos', procs)}`;
      return `<table class="tbl"><thead><tr><th>PID</th><th>Comando</th><th>Estado</th></tr></thead><tbody>${list.map((p) => `<tr><td><code>${escapeHtml(p.pid)}</code></td><td><code>${escapeHtml(p.cmd || p.name)}</code></td><td>${escapeHtml(p.status || 'running')}</td></tr>`).join('')}</tbody></table>`;
    }
    case 'containers': {
      const list = conts?.containers || conts?.data?.containers || [];
      if (!list.length) return `<div class="muted">Nenhum container interno retornado.</div>${renderJsonToggle('Saída bruta de containers', conts)}`;
      return `<table class="tbl"><thead><tr><th>ID/Nome</th><th>Imagem</th><th>Estado</th></tr></thead><tbody>${list.map((c) => `<tr><td><code>${escapeHtml(c.name || c.id)}</code></td><td>${escapeHtml(c.image || 'N/A')}</td><td>${badge(c.status || 'UNKNOWN', statusKind(c.status))}</td></tr>`).join('')}</tbody></table>`;
    }
    case 'rede':
      return renderEvidenceViewer('Política de Rede', [
        { label: 'Modo', value: det.networkPolicy?.mode || 'UNAVAILABLE' },
        { label: 'Hosts bloqueados', value: (det.networkPolicy?.denyHosts || []).join(', ') || 'Nenhum' },
      ]);
    case 'recursos':
      return renderEvidenceViewer('Recursos Alocados', [
        { label: 'CPUs', value: det.resources?.cpus ?? 'UNAVAILABLE' },
        { label: 'Memória', value: det.resources?.memory ?? 'UNAVAILABLE' },
      ]);
    case 'sessoes':
      return renderEvidenceViewer('Sessões & Abertura', [
        { label: 'Último lab:open', value: openRes ? (openRes.command || openRes.status || 'Resolvido') : 'Não solicitado' },
      ]);
    case 'logs':
      return `<pre class="mono">${escapeHtml(logs?.logs || logs?.data?.logs || 'Sem logs disponíveis para este laboratório.')}</pre>`;
    case 'validacoes':
      return renderValidationResult(state.data.validations);
    case 'historico':
      return renderOperationTimeline((state.operationLog || []).filter((e) => e.action.startsWith('lab:')));
    default:
      return '<div class="muted">Aba desconhecida.</div>';
  }
}

export function renderLabs(state) {
  const { managed, external } = partitionSandboxes(state.data.labs);
  const templates = state.data.templates?.templates || [];
  const selected = state.selectedLabId;
  const baseline = state.data.devBaseline;
  const localProfiles = Array.isArray(baseline?.localLabProfiles) ? baseline.localLabProfiles : [];
  const form = state.labPlanForm || {};

  if (state.environmentFilter === 'host') {
    return `
      ${renderSectionHeader('labs', 'Laboratórios', 'Filtro de ambiente definido para "Ambiente Principal (Host)"')}
      <section class="card"><div class="muted">Altere o filtro de ambiente no topo para "Todos" ou "Laboratórios Isolados" para visualizar e gerenciar instâncias SBX.</div></section>
    `;
  }

  const renderRows = (items, isManaged) =>
    items
      .map((sb) => {
        const id = sb.name || sb.id;
        return `<tr>
          <td><code>${escapeHtml(id)}</code></td>
          <td>${badge(isManaged ? 'GERENCIADO' : 'EXTERNO SBX', isManaged ? 'ok' : 'neutral')}</td>
          <td>${badge(sb.status || 'UNKNOWN', statusKind(sb.status))}</td>
          <td>${valOrUnavailable(sb.provisionerState?.templateId)}</td>
          <td>${valOrUnavailable(sb.provisionerState?.agent || sb.agent)}</td>
          <td class="actions-cell">
            <button type="button" data-select-lab="${escapeHtml(id)}">Inspecionar</button>
            <button type="button" data-verify-lab="${escapeHtml(id)}">Verificar</button>
            <button type="button" data-open-lab="${escapeHtml(id)}">Abrir (Dry-Run)</button>
            <button type="button" data-compare-lab="${escapeHtml(id)}">Comparar</button>
            <button type="button" data-confirm-action="lab:start" data-lab="${escapeHtml(id)}">Iniciar</button>
            <button type="button" data-confirm-action="lab:stop" data-lab="${escapeHtml(id)}">Parar</button>
            ${isManaged ? `<button type="button" class="btn-danger" data-confirm-action="lab:rm" data-lab="${escapeHtml(id)}">Remover</button>` : ''}
          </td>
        </tr>`;
      })
      .join('');

  const detailTabs = LAB_DETAIL_TABS.map(
    (t) => `<button type="button" class="tab-btn ${state.activeLabTab === t ? 'active' : ''}" data-lab-tab="${t}">${escapeHtml(t)}</button>`,
  ).join('');

  const tplOptions = templates
    .map((t) => `<option value="${escapeHtml(t.id)}"${form.template === t.id ? ' selected' : ''}>${escapeHtml(t.id)} — ${escapeHtml(t.name)}</option>`)
    .join('');

  const profileOptions = localProfiles
    .map((p) => `<option value="${escapeHtml(p.paramsFile)}"${form.paramsFile === p.paramsFile ? ' selected' : ''}>${escapeHtml(p.name)} (${escapeHtml(p.template || 'custom')})</option>`)
    .join('');

  return `
    ${renderSectionHeader('labs', 'Laboratórios Isolados', 'Provisionamento parametrizado, ciclo de vida e observabilidade de sandboxes SBX')}
    <div class="grid-2">
      <section class="card">
        <h3>Saúde do Provisionador (lab:doctor)</h3>
        ${renderEvidenceViewer('Lab Doctor', [
          { label: 'Status', value: state.data.labDoctor?.status || 'UNAVAILABLE' },
          { label: 'Daemon SBX', value: state.data.sandboxStatus?.status || 'UNAVAILABLE' },
        ])}
      </section>
      <section class="card">
        <h3>Planejar ou Criar Laboratório Parametrizado</h3>
        <div class="form-grid">
          <label>Template:
            <select id="lab-form-template">
              ${tplOptions || `<option value="${escapeHtml(form.template || 'single-repo-development')}">${escapeHtml(form.template || 'single-repo-development')}</option>`}
            </select>
          </label>
          <label>Nome da instância:
            <input id="lab-form-name" type="text" value="${escapeHtml(form.name || '')}" placeholder="operacao-limite-dev" />
          </label>
          <label>Perfil local autorizado (.local/laboratories):
            <select id="lab-form-params-file">
              <option value="">Sem arquivo de parâmetros</option>
              ${profileOptions}
            </select>
          </label>
        </div>
        <div class="actions">
          <button type="button" id="btn-plan-lab-form">Planejar (lab:plan)</button>
          <button type="button" id="btn-create-lab-form" class="btn-danger">Criar Laboratório (Confirmação)</button>
        </div>
      </section>
    </div>

    ${state.data.labPlan ? renderOperationPlan(state.data.labPlan) : ''}

    <section class="card">
      <h3>Instâncias de Laboratório e Sandboxes</h3>
      <table class="tbl">
        <thead><tr><th>ID</th><th>Origem</th><th>Estado</th><th>Template</th><th>Agente</th><th>Ações</th></tr></thead>
        <tbody>${renderRows(managed, true)}${renderRows(external, false) || (!managed.length ? '<tr><td colspan="6" class="muted">Nenhuma sandbox encontrada.</td></tr>' : '')}</tbody>
      </table>
    </section>

    ${selected ? `
      <section class="card">
        <h3>Detalhe: <code>${escapeHtml(selected)}</code></h3>
        <div class="tab-bar">${detailTabs}</div>
        <div class="tab-body">${renderLabDetailBody(state)}</div>
      </section>
    ` : ''}
  `;
}

export function renderProjects(state) {
  const rawProjects = state.data.projects?.data?.projects || state.data.projects?.projects || [];
  const projects = state.environmentFilter === 'lab'
    ? rawProjects.filter((p) => p.environment === 'lab')
    : state.environmentFilter === 'host'
      ? rawProjects.filter((p) => (p.environment || 'host') === 'host')
      : rawProjects;

  const { managed } = partitionSandboxes(state.data.labs);
  const labOptions = managed
    .map((l) => `<option value="${escapeHtml(l.name)}"${state.selectedLabId === l.name ? ' selected' : ''}>${escapeHtml(l.name)}</option>`)
    .join('');

  const rows = projects
    .map((p) => {
      const targetPath = p.path || '';
      return `<tr>
        <td><code>${escapeHtml(p.id || p.name)}</code></td>
        <td>${escapeHtml(p.environment || 'host')}</td>
        <td>${valOrUnavailable(p.branch)}</td>
        <td>${badge(p.dirty ? 'MODIFICADO' : 'LIMPO', p.dirty ? 'warn' : 'ok')}</td>
        <td>${valOrUnavailable(p.status)}</td>
        <td>${targetPath ? `<button type="button" data-project-doctor="${escapeHtml(targetPath)}">Diagnosticar</button>` : '<span class="muted">Sem caminho</span>'}</td>
      </tr>`;
    })
    .join('');

  const cmp = state.data.comparison;
  const doc = state.data.projectDoctor;

  return `
    ${renderSectionHeader('projects', 'Central de Projetos', 'Inventário, diagnóstico individual (projects:doctor) e comparação Host vs Laboratório')}
    <section class="card">
      <h3>Catálogo de Projetos (${projects.length})</h3>
      <table class="tbl"><thead><tr><th>Projeto</th><th>Ambiente</th><th>Branch</th><th>Working Tree</th><th>Status</th><th>Ações</th></tr></thead><tbody>${rows || '<tr><td colspan="6" class="muted">Nenhum projeto no filtro atual.</td></tr>'}</tbody></table>
    </section>
    ${doc ? `<section class="card"><h3>Resultado projects:doctor</h3>${renderValidationResult(doc)}</section>` : ''}
    <section class="card">
      <div class="card-head">
        <h3>Comparação Host vs Laboratório</h3>
        <div class="actions">
          <select id="compare-lab-select" aria-label="Laboratório para comparação">
            <option value="">Selecione um laboratório...</option>
            ${labOptions}
          </select>
          <button type="button" id="btn-run-compare">Comparar (lab:compare)</button>
        </div>
      </div>
      ${cmp ? renderEvidenceViewer('Comparação', [
        { label: 'Compatível', value: cmp.ok ? 'SIM' : `BLOQUEADO (${cmp.reason || 'divergência'})` },
        { label: 'Regressões', value: cmp.hasRegressions ? `${cmp.regressions?.length || 0} detectadas` : 'Nenhuma' },
        { label: 'Branch Host / Lab', value: `${cmp.host?.branch || 'N/A'} vs ${cmp.lab?.branch || 'N/A'}` },
      ]) + renderJsonToggle('JSON técnico da comparação', cmp) : '<div class="muted">Selecione um laboratório e clique em Comparar.</div>'}
    </section>
  `;
}

export function renderStructure(state) {
  const baseline = state.data.devBaseline;
  const nodes = Array.isArray(baseline?.treeNodes) ? baseline.treeNodes : [];
  const f = state.structureFilter || { query: '', layer: 'all' };
  const selected = nodes.find((n) => n.path === state.selectedTreeNode) || null;

  return `
    ${renderSectionHeader('structure', 'Estrutura do Projeto (Prévia TreeProject)', 'Representação estrutural preliminar derivada da baseline observada')}
    <section class="card">
      <div class="banner-info">Contrato preliminar: a descoberta profunda, snapshots e comparação estrutural pertencem à futura feature <code>tools/tree-project</code>.</div>
      <div class="filter-bar">
        <input id="structure-filter-query" type="text" placeholder="Buscar por caminho ou papel..." value="${escapeHtml(f.query || '')}" />
        <select id="structure-filter-layer" aria-label="Filtrar camada FMA">
          <option value="all"${f.layer === 'all' ? ' selected' : ''}>Todas as camadas</option>
          <option value="app"${f.layer === 'app' ? ' selected' : ''}>App / Composition</option>
          <option value="platform"${f.layer === 'platform' ? ' selected' : ''}>Platform</option>
          <option value="features"${f.layer === 'features' ? ' selected' : ''}>Features</option>
          <option value="unclassified"${f.layer === 'unclassified' ? ' selected' : ''}>Outras raízes</option>
        </select>
      </div>
      ${renderTreeViewer(nodes, f, state.selectedTreeNode)}
    </section>
    ${selected ? `
      <section class="card">
        <h3>Componente Selecionado: <code>${escapeHtml(selected.path)}</code></h3>
        ${renderEvidenceViewer('Metadados do nó', [
          { label: 'Camada FMA', value: selected.layer },
          { label: 'Papel', value: selected.role || selected.kind },
          { label: 'Git', value: selected.gitDirty ? 'Modificado' : 'Limpo' },
        ])}
      </section>
    ` : ''}
  `;
}

export function renderArchitecture(state) {
  const baseline = state.data.devBaseline;
  const fma = baseline?.fma;
  const verifyFast = state.data.devVerifyFast;

  return `
    ${renderSectionHeader('architecture', 'Arquitetura & Fronteiras FMA', 'Visão declarada em fma.config.json e preparação para Architecture Intelligence')}
    <div class="grid-2">
      <section class="card">
        <h3>Camadas Declaradas (fma.config.json)</h3>
        <ul class="kv-list">
          <li><span>Perfil:</span> <code>${valOrUnavailable(fma?.profile)}</code></li>
          <li><span>App roots:</span> <code>${escapeHtml((fma?.app || []).join(', ') || 'UNAVAILABLE')}</code></li>
          <li><span>Platform:</span> <code>${escapeHtml((fma?.platform || []).join(', ') || 'UNAVAILABLE')}</code></li>
          <li><span>Features:</span> <code>${escapeHtml((fma?.features || []).join(', ') || 'UNAVAILABLE')}</code></li>
        </ul>
      </section>
      <section class="card">
        <div class="card-head">
          <h3>Status Architecture Intelligence</h3>
          ${badge('PLANEJADA', 'neutral')}
        </div>
        <p class="muted">Grafo interativo de dependências, análise de impacto e comparação entre perspectivas serão fornecidos pela futura feature <code>tools/architecture</code>.</p>
        ${verifyFast?.gates?.['QG-ARCH'] ? renderQualityGateStatus({ 'QG-ARCH': verifyFast.gates['QG-ARCH'] }) : '<button type="button" data-run-op="dev:verify-fast">Verificar Fronteiras (QG-ARCH)</button>'}
      </section>
    </div>
  `;
}

export function renderImplementations(state) {
  const sessions = state.data.executions?.sessions || [];
  return `
    ${renderSectionHeader('implementations', 'Implementações (Prévia Execution Pipeline)', 'Acompanhamento de ciclos de implementação e integração futura')}
    <section class="card">
      <div class="card-head">
        <h3>Execution Pipeline</h3>
        ${badge('PLANEJADA', 'neutral')}
      </div>
      <p class="muted">A feature <code>tools/execution-pipeline</code> ainda não foi implementada. Abaixo estão exibidas apenas sessões já observadas pelo Execution History.</p>
      ${renderEvidenceViewer('Resumo observado', [
        { label: 'Sessões registradas', value: String(sessions.length) },
        { label: 'Engine definitivo', value: 'tools/execution-pipeline (Onda 6 — PLANEJADA)' },
      ])}
    </section>
  `;
}

export function renderValidations(state) {
  const val = state.data.validations;
  const verifyFast = state.data.devVerifyFast;
  const gov = state.data.devGovernance;
  const reqs = state.data.requirements;
  const reqItems = reqs?.coverage?.items || [];
  const { managed } = partitionSandboxes(state.data.labs);
  const labOptions = managed.map((l) => `<option value="${escapeHtml(l.name)}">${escapeHtml(l.name)}</option>`).join('');

  const reqRows = reqItems
    .map(
      (r) => `<tr>
        <td><code>${escapeHtml(r.id)}</code></td>
        <td>${escapeHtml(r.type)}</td>
        <td>${escapeHtml(r.title)}</td>
        <td>${badge(r.status, statusKind(r.status))}</td>
        <td>${escapeHtml((r.linkedVerifiers || []).join(', ') || 'Sem vínculo explícito')}</td>
      </tr>`,
    )
    .join('');

  return `
    ${renderSectionHeader('validations', 'Validações e Quality Gates', 'Execução controlada de verificações no repositório e em laboratórios')}
    <div class="grid-2">
      <section class="card">
        <div class="card-head">
          <h3>Quality Gates do Repositório (verify:fast)</h3>
          <button type="button" data-run-op="dev:verify-fast">Executar verify:fast</button>
        </div>
        ${renderValidationResult(verifyFast)}
      </section>
      <section class="card">
        <div class="card-head">
          <h3>Validação de Laboratório (lab:verify)</h3>
          <div class="actions">
            <select id="verify-lab-select" aria-label="Laboratório para verificar">
              <option value="">Selecione um laboratório...</option>
              ${labOptions}
            </select>
            <button type="button" id="btn-run-lab-verify">Executar lab:verify</button>
          </div>
        </div>
        ${renderValidationResult(val)}
      </section>
    </div>
    <section class="card">
      <div class="card-head">
        <h3>Governança de Documentação, Skills &amp; Scripts</h3>
        <button type="button" data-run-op="dev:governance-report">Executar Governança</button>
      </div>
      ${
        gov
          ? `${renderQualityGateStatus(gov.gates)}
             ${renderEvidenceViewer('Métricas de Governança', [
               { label: 'Cobertura inline', value: `${Math.round((gov.gates?.['QG-INLINE']?.coverage?.coverageRatio || 0) * 100)}% (${gov.gates?.['QG-INLINE']?.coverage?.documentedEntities || 0}/${gov.gates?.['QG-INLINE']?.coverage?.totalEntities || 0})` },
               { label: 'Skills válidas', value: `${gov.gates?.['QG-SKILL']?.coverage?.validSkills || 0}/${gov.gates?.['QG-SKILL']?.coverage?.totalSkills || 0}` },
               { label: 'Scripts verificados', value: `${gov.gates?.['QG-SCRIPT']?.coverage?.totalScripts || 0} (JS: ${gov.gates?.['QG-SCRIPT']?.coverage?.checkedJs || 0}, SH: ${gov.gates?.['QG-SCRIPT']?.coverage?.checkedSh || 0})` },
               { label: 'Dívida baseline (inline/scripts)', value: `${gov.gates?.['QG-INLINE']?.debtCount ?? 0} / ${gov.gates?.['QG-SCRIPT']?.debtCount ?? 0}` },
             ])}
             ${renderJsonToggle('JSON técnico da governança', gov)}`
          : '<div class="muted">Clique em "Executar Governança" para auditar documentação inline, skills, scripts e metaverificação (QG-META).</div>'
      }
    </section>
    <section class="card">
      <h3>Requisitos Funcionais e Não Funcionais (RF/RNF)</h3>
      <table class="tbl"><thead><tr><th>ID</th><th>Tipo</th><th>Título</th><th>Status</th><th>Verificadores Vinculados</th></tr></thead><tbody>${reqRows || '<tr><td colspan="5" class="muted">Nenhum requisito declarado no projeto.</td></tr>'}</tbody></table>
    </section>
  `;
}

export function renderExecutions(state) {
  const list = state.data.executions?.sessions || [];
  const f = state.executionFilter || { project: '', environment: 'all', status: 'all' };
  const effectiveEnv = state.environmentFilter === 'lab'
    ? 'ambiente'
    : state.environmentFilter === 'host'
      ? 'host'
      : f.environment;

  const filtered = list.filter((s) => {
    if (f.project && !String(s.projectIdentifier || '').toLowerCase().includes(f.project.toLowerCase())) return false;
    if (effectiveEnv !== 'all' && s.environment !== effectiveEnv) return false;
    if (f.status !== 'all' && s.status !== f.status) return false;
    return true;
  });

  const rows = filtered
    .map(
      (s) => `<tr>
        <td><code>${escapeHtml(String(s.conversationId || '').slice(0, 8))}</code></td>
        <td>${escapeHtml(s.projectIdentifier)}</td>
        <td>${escapeHtml(s.environment)}</td>
        <td>${badge(s.isAuxiliary ? 'AUXILIAR' : 'PRINCIPAL', 'neutral')}</td>
        <td>${badge(s.status, statusKind(s.status))}</td>
        <td>${valOrUnavailable(s.turnsCount)}</td>
      </tr>`,
    )
    .join('');

  return `
    ${renderSectionHeader('executions', 'Central de Execuções', 'Metadados do Execution History com filtros ativos (sem expor transcripts)')}
    <section class="card">
      <div class="filter-bar">
        <input id="exec-filter-project" type="text" placeholder="Filtrar por projeto..." value="${escapeHtml(f.project || '')}" />
        <select id="exec-filter-env" aria-label="Filtrar ambiente de execução">
          <option value="all"${f.environment === 'all' ? ' selected' : ''}>Todos os ambientes</option>
          <option value="host"${f.environment === 'host' ? ' selected' : ''}>Host</option>
          <option value="ambiente"${f.environment === 'ambiente' ? ' selected' : ''}>Ambiente/Lab</option>
        </select>
        <select id="exec-filter-status" aria-label="Filtrar status">
          <option value="all"${f.status === 'all' ? ' selected' : ''}>Todos os status</option>
          <option value="COMPLETED"${f.status === 'COMPLETED' ? ' selected' : ''}>COMPLETED</option>
          <option value="RUNNING"${f.status === 'RUNNING' ? ' selected' : ''}>RUNNING</option>
          <option value="ERROR"${f.status === 'ERROR' ? ' selected' : ''}>ERROR</option>
        </select>
      </div>
      <table class="tbl"><thead><tr><th>ID</th><th>Projeto</th><th>Ambiente</th><th>Tipo</th><th>Status</th><th>Turnos</th></tr></thead><tbody>${rows || '<tr><td colspan="6" class="muted">Nenhuma execução corresponde aos filtros atuais.</td></tr>'}</tbody></table>
    </section>
  `;
}

export function renderExperiments(state) {
  const exps = state.data.experiments?.experiments || [];
  const rows = exps
    .map(
      (e) => `<tr>
        <td><code>${escapeHtml(e.id)}</code></td>
        <td>${escapeHtml(e.model)}</td>
        <td>${escapeHtml(e.agent)}</td>
        <td>${escapeHtml(e.environment)}</td>
        <td>${valOrUnavailable(e.metrics?.inputTokens)}</td>
        <td>${e.cost ? `${escapeHtml(e.cost.amount)} ${e.cost.estimated ? '(ESTIMADO)' : ''}` : '<span class="muted">UNAVAILABLE</span>'}</td>
      </tr>`,
    )
    .join('');

  return `
    ${renderSectionHeader('experiments', 'Experimentos e Comparação de Modelos', 'Métricas verificáveis com sinalização explícita de custos estimados')}
    <section class="card">
      <table class="tbl"><thead><tr><th>ID</th><th>Modelo</th><th>Agente</th><th>Ambiente</th><th>Tokens Entrada</th><th>Custo</th></tr></thead><tbody>${rows || '<tr><td colspan="6" class="muted">Nenhum experimento registrado.</td></tr>'}</tbody></table>
    </section>
  `;
}

export function renderDiagnostics(state) {
  const sbx = state.data.sandboxDoctor;
  const st = state.data.sandboxStatus;
  return `
    ${renderSectionHeader('diagnostics', 'Diagnósticos & Observabilidade', 'Estado do daemon SBX, logs e auditoria das operações da ponte')}
    <div class="grid-2">
      <section class="card">
        <h3>Diagnóstico SBX</h3>
        ${renderEvidenceViewer('SBX', [
          { label: 'Estado operacional', value: sbx?.operationalState || 'UNKNOWN' },
          { label: 'Versão SBX', value: sbx?.version || 'UNAVAILABLE' },
          { label: 'Status do Daemon', value: st?.status || (st?.ok ? 'RUNNING' : 'UNAVAILABLE') },
          { label: 'Autenticação', value: sbx?.auth?.authenticated ? 'OK' : 'Pendente/Indisponível' },
        ])}
        ${renderJsonToggle('JSON técnico do SBX', sbx || { operationalState: 'UNKNOWN' })}
      </section>
      <section class="card">
        <h3>Logs do Daemon SBX (limite ${escapeHtml(state.autoRefresh.logsTail)} linhas)</h3>
        <pre class="mono">${escapeHtml(state.data.sandboxLogs?.logs || 'Sem logs carregados.')}</pre>
      </section>
    </div>
    <section class="card">
      <h3>Histórico Auditável de Operações</h3>
      ${renderOperationTimeline(state.operationLog)}
    </section>
  `;
}

export function renderSettings(state) {
  const cs = state.contractStatus || {};
  return `
    ${renderSectionHeader('settings', 'Configurações & Contrato', 'Preferências da sessão, cache e negociação de contrato')}
    <section class="card">
      <ul class="kv-list">
        <li><span>Auto-refresh:</span> <strong>${state.autoRefresh.enabled ? `Ativo (${state.autoRefresh.intervalSec}s)` : 'Desativado (sob demanda)'}</strong></li>
        <li><span>Limite de linhas de log:</span> <strong>${escapeHtml(state.autoRefresh.logsTail)}</strong></li>
        <li><span>Última atualização:</span> <strong>${valOrUnavailable(state.lastUpdatedAt)}</strong></li>
        <li><span>Negociação de contrato:</span> ${badge(cs.compatible ? `OK (v${cs.contractVersion || '2.0'})` : `INCOMPATÍVEL (${cs.reason || 'erro'})`, cs.compatible ? 'ok' : 'err')}</li>
        <li><span>Versão da ponte:</span> <strong>${valOrUnavailable(cs.bridgeVersion)}</strong></li>
      </ul>
      <div class="actions">
        <button type="button" id="btn-toggle-autorefresh">${state.autoRefresh.enabled ? 'Desativar Auto-refresh' : 'Ativar Auto-refresh (30s)'}</button>
        <button type="button" id="btn-clear-cache" class="btn-secondary">Invalidar Cache e Atualizar</button>
      </div>
    </section>
  `;
}

export function renderActiveSection(state) {
  let content = '';
  switch (state.activeSection) {
    case 'overview': content = renderOverview(state); break;
    case 'development': content = renderDevelopment(state); break;
    case 'host': content = renderHost(state); break;
    case 'projects': content = renderProjects(state); break;
    case 'labs': content = renderLabs(state); break;
    case 'structure': content = renderStructure(state); break;
    case 'architecture': content = renderArchitecture(state); break;
    case 'implementations': content = renderImplementations(state); break;
    case 'executions': content = renderExecutions(state); break;
    case 'validations': content = renderValidations(state); break;
    case 'experiments': content = renderExperiments(state); break;
    case 'diagnostics': content = renderDiagnostics(state); break;
    case 'settings': content = renderSettings(state); break;
    default: content = renderOverview(state); break;
  }
  const helpDrawer = renderContextualHelpDrawer(SECTION_DOCS[state.activeSection], Boolean(state.helpOpen));
  return `${helpDrawer}${content}`;
}
