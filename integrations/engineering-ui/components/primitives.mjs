/**
 * @fileoverview Componentes visuais puros e reutilizáveis da Engineering UI (`v0.3.0`).
 *
 * Regras:
 * - Zero dependência de DOM direto ou SDK Docker Desktop.
 * - Todos os valores dinâmicos passam obrigatoriamente por `escapeHtml`.
 * - Componentes recebem dados estruturados e emitem intenções via atributos `data-*`.
 */

export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function badge(text, kind = 'neutral') {
  return `<span class="badge badge-${escapeHtml(kind)}">${escapeHtml(text)}</span>`;
}

export function statusKind(status) {
  const s = String(status || '').toUpperCase();
  if (['PASS', 'READY', 'OK', 'RUNNING', 'AUTHENTICATED', 'COMPLETED', 'VERIFICADA', 'OBSERVADA'].includes(s)) return 'ok';
  if (['FAIL', 'ERROR', 'AUTH_REQUIRED', 'PERMISSION_DENIED', 'CONFLICT', 'FAILED', 'REPROVADO'].includes(s)) return 'err';
  if (['BLOCKED', 'DAEMON_STOPPED', 'PARTIAL', 'OUTDATED', 'STALE', 'EM_ANDAMENTO', 'BLOQUEADA', 'MODIFICADO'].includes(s)) return 'warn';
  return 'neutral';
}

export function valOrUnavailable(val) {
  return val === null || val === undefined || val === ''
    ? '<span class="muted">UNAVAILABLE</span>'
    : escapeHtml(val);
}

export function renderJsonToggle(label, data) {
  return `
    <details class="json-toggle">
      <summary>${escapeHtml(label || 'Inspecionar JSON técnico')}</summary>
      <pre class="mono">${escapeHtml(JSON.stringify(data ?? null, null, 2))}</pre>
    </details>
  `;
}

export function renderEnvironmentSelector(selected = 'all') {
  return `
    <label for="env-filter">Ambiente:</label>
    <select id="env-filter" aria-label="Filtrar por ambiente">
      <option value="all"${selected === 'all' ? ' selected' : ''}>Todos (Host + Laboratórios)</option>
      <option value="host"${selected === 'host' ? ' selected' : ''}>Ambiente Principal (Host)</option>
      <option value="lab"${selected === 'lab' ? ' selected' : ''}>Laboratórios Isolados (SBX)</option>
    </select>
  `;
}

export function renderProjectSelector(projects = [], selectedId = null) {
  const opts = projects
    .map((p) => {
      const id = String(p.id || p.name || p.path || '');
      const label = p.name || p.id || p.path;
      return `<option value="${escapeHtml(id)}"${selectedId === id ? ' selected' : ''}>${escapeHtml(label)}</option>`;
    })
    .join('');
  return `
    <select id="project-selector" aria-label="Selecionar projeto">
      <option value="">Selecione um projeto...</option>
      ${opts}
    </select>
  `;
}

export function renderQualityGateStatus(gatesObj) {
  if (!gatesObj || typeof gatesObj !== 'object' || Object.keys(gatesObj).length === 0) {
    return '<div class="muted">Nenhuma execução recente de Quality Gates registrada nesta sessão.</div>';
  }
  const rows = Object.entries(gatesObj)
    .map(
      ([gateId, info]) => `
        <tr>
          <td><code>${escapeHtml(gateId)}</code></td>
          <td>${badge(info?.status || 'NOT_RUN', statusKind(info?.status))}</td>
          <td>${escapeHtml(info?.reason || (info?.ok ? 'Critérios atendidos' : 'Verificar detalhes'))}</td>
        </tr>`,
    )
    .join('');
  return `<table class="tbl"><thead><tr><th>Gate</th><th>Status</th><th>Resumo</th></tr></thead><tbody>${rows}</tbody></table>`;
}

export function renderValidationResult(result) {
  if (!result) {
    return '<div class="muted">Validação ainda não executada (`NOT_RUN`).</div>';
  }
  const status = result.status || (result.ok ? 'PASS' : 'FAIL');
  const checks = Array.isArray(result.results) ? result.results : Array.isArray(result.checks) ? result.checks : [];
  const checkRows = checks
    .map(
      (c) => `<tr><td><code>${escapeHtml(c.id || c.name)}</code></td><td>${badge(c.status || (c.ok ? 'PASS' : 'FAIL'), statusKind(c.status || (c.ok ? 'PASS' : 'FAIL')))}</td><td>${valOrUnavailable(c.exitCode)}</td></tr>`,
    )
    .join('');
  return `
    <div class="val-summary">
      <span>Estado: ${badge(status, statusKind(status))}</span>
      ${result.profile ? `<span>Perfil: <code>${escapeHtml(result.profile)}</code></span>` : ''}
      ${result.summary ? `<span class="muted">PASS: ${escapeHtml(result.summary.PASS ?? 0)} · FAIL: ${escapeHtml(result.summary.FAIL ?? 0)}</span>` : ''}
    </div>
    ${checkRows ? `<table class="tbl"><thead><tr><th>Verificação</th><th>Status</th><th>Exit</th></tr></thead><tbody>${checkRows}</tbody></table>` : ''}
    ${result.gates ? renderQualityGateStatus(result.gates) : ''}
    ${renderJsonToggle('JSON técnico da validação', result)}
  `;
}

export function renderOperationPlan(plan) {
  if (!plan) return '';
  const status = plan.status || (plan.ok ? 'READY' : 'BLOCKED');
  const steps = Array.isArray(plan.steps) ? plan.steps : [];
  return `
    <div class="card plan-card">
      <div class="card-head">
        <h4>Plano de Provisionamento ${badge(status, statusKind(status))}</h4>
        ${plan.effective?.name ? `<code>${escapeHtml(plan.effective.name)}</code>` : ''}
      </div>
      ${plan.errors?.length ? `<div class="error-inline">${escapeHtml(plan.errors.join(', '))}</div>` : ''}
      ${steps.length ? `<ul class="kv-list">${steps.map((s) => `<li><span>${escapeHtml(s.step || s.id || 'Etapa')}</span><strong>${escapeHtml(s.detail || s.status || 'OK')}</strong></li>`).join('')}</ul>` : ''}
      ${renderJsonToggle('JSON técnico do plano', plan)}
    </div>
  `;
}

export function renderEvidenceViewer(title, items = []) {
  if (!items || items.length === 0) {
    return `<div class="muted">Sem evidências disponíveis para ${escapeHtml(title)}.</div>`;
  }
  return `
    <ul class="kv-list">
      ${items.map((item) => `<li><span>${escapeHtml(item.label || item.id)}</span><strong>${escapeHtml(item.value ?? item.status ?? '')}</strong></li>`).join('')}
    </ul>
  `;
}

export function renderContextualHelpDrawer(docSpec, isOpen = false) {
  if (!isOpen || !docSpec) return '';
  return `
    <aside class="help-drawer card" aria-label="Ajuda contextual">
      <div class="card-head">
        <h3>Ajuda Contextual — ${escapeHtml(docSpec.title)}</h3>
        <button type="button" id="btn-close-help" class="btn-secondary">Fechar</button>
      </div>
      <p>${escapeHtml(docSpec.purpose)}</p>
      <ul class="kv-list">
        <li><span>Fontes de dados:</span> <code>${escapeHtml((docSpec.dataSources || []).join(', '))}</code></li>
        <li><span>Pré-requisitos:</span> <span>${escapeHtml((docSpec.prerequisites || []).join('; '))}</span></li>
        <li><span>Efeitos:</span> <span>${escapeHtml(docSpec.effects)}</span></li>
        <li><span>Limitações:</span> <span>${escapeHtml(docSpec.limitations)}</span></li>
        <li><span>Documentação:</span> <code>${escapeHtml((docSpec.relatedDocs || []).join(', '))}</code></li>
      </ul>
    </aside>
  `;
}

export function renderWaveTable(waves = [], selectedWaveId = null) {
  const rows = waves
    .map((w) => {
      const selected = w.id === selectedWaveId;
      return `
        <tr class="${selected ? 'row-selected' : ''}">
          <td><code>${escapeHtml(w.id)}</code></td>
          <td>${escapeHtml(w.title)}</td>
          <td>${badge(w.plannedStatus, statusKind(w.plannedStatus))}</td>
          <td>${badge(w.observedStatus || w.plannedStatus, statusKind(w.observedStatus || w.plannedStatus))}</td>
          <td>${badge(w.verifiedByExecution ? 'COMPROVADA' : 'PENDENTE', w.verifiedByExecution ? 'ok' : 'neutral')}</td>
          <td><button type="button" data-select-wave="${escapeHtml(w.id)}">Detalhes</button></td>
        </tr>`;
    })
    .join('');

  return `
    <table class="tbl">
      <thead><tr><th>ID</th><th>Onda</th><th>Planejado</th><th>Observado</th><th>Verificação</th><th>Ação</th></tr></thead>
      <tbody>${rows}</tbody>
    </table>
  `;
}

export function renderTreeViewer(nodes = [], filter = { query: '', layer: 'all' }, selectedPath = null) {
  const q = String(filter?.query || '').trim().toLowerCase();
  const layer = String(filter?.layer || 'all');
  const filtered = nodes.filter((n) => {
    if (layer !== 'all' && n.layer !== layer) return false;
    if (q && !String(n.path || '').toLowerCase().includes(q) && !String(n.role || '').toLowerCase().includes(q)) return false;
    return true;
  });

  if (filtered.length === 0) {
    return '<div class="muted">Nenhum componente estrutural corresponde ao filtro atual.</div>';
  }

  const rows = filtered
    .map((n) => {
      const sel = n.path === selectedPath;
      return `
        <tr class="${sel ? 'row-selected' : ''}">
          <td><code>${escapeHtml(n.path)}</code></td>
          <td>${badge(n.layer || 'unclassified', n.layer === 'platform' ? 'ok' : n.layer === 'features' ? 'neutral' : 'warn')}</td>
          <td>${escapeHtml(n.role || n.kind || 'diretório')}</td>
          <td>${badge(n.gitDirty ? 'MODIFICADO' : 'LIMPO', n.gitDirty ? 'warn' : 'ok')}</td>
          <td><button type="button" data-select-tree="${escapeHtml(n.path)}">Selecionar</button></td>
        </tr>`;
    })
    .join('');

  return `
    <table class="tbl">
      <thead><tr><th>Caminho Relativo</th><th>Camada FMA</th><th>Papel</th><th>Git</th><th>Ação</th></tr></thead>
      <tbody>${rows}</tbody>
    </table>
  `;
}

export function renderOperationTimeline(entries = []) {
  if (!entries || entries.length === 0) {
    return '<div class="muted">Nenhuma operação executada na ponte nesta sessão.</div>';
  }
  const rows = entries
    .slice(0, 15)
    .map(
      (e) => `
        <tr>
          <td><code>${escapeHtml(e.action)}</code></td>
          <td>${badge(e.effect, e.effect === 'destructive' ? 'err' : e.effect === 'mutate' || e.effect === 'verify' ? 'warn' : 'neutral')}</td>
          <td>${badge(e.status, statusKind(e.status))}</td>
          <td>${escapeHtml(e.durationMs)}ms</td>
          <td>${valOrUnavailable(e.exitCode)}</td>
          <td class="muted">${escapeHtml(e.error || e.component)}</td>
        </tr>`,
    )
    .join('');
  return `
    <table class="tbl">
      <thead><tr><th>Operação</th><th>Efeito</th><th>Status</th><th>Duração</th><th>Exit</th><th>Detalhe</th></tr></thead>
      <tbody>${rows}</tbody>
    </table>
  `;
}
