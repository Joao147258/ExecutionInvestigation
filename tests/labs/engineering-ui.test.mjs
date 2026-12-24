/**
 * @fileoverview Testes da Engineering UI compartilhada, controller (cache, concorrência,
 * preservação de erros em mutação), adaptadores (mock e Docker Desktop) e empacotamento.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { createDockerDesktopAdapter } from '../../integrations/docker-desktop-extension/adapters/docker-desktop-adapter.mjs';
import {
  CONTRACT_VERSION,
  createEngineeringController,
  createMockAdapter,
  escapeHtml,
  LAB_DETAIL_TABS,
  renderActiveSection,
  requestConfirmation,
  setActiveSection,
  setEnvironmentFilter,
  setExecutionFilter,
  setStructureFilter,
  UI_SECTIONS,
} from '../../integrations/engineering-ui/index.mjs';

test('Engineering UI renders all 13 sections, 12 distinct lab tabs, and enforces active filters', async () => {
  const adapter = createMockAdapter({ scenario: 'ready' });
  const ctrl = createEngineeringController({ adapter });

  for (const sec of UI_SECTIONS) {
    await ctrl.navigateTo(sec.id, { force: true });
    const html = renderActiveSection(ctrl.getState());
    assert.ok(html.length > 40, `Section ${sec.id} rendered empty`);
  }

  // 12 abas de detalhe do laboratório com conteúdo distinto
  await ctrl.navigateTo('labs', { force: true });
  ctrl.update((st) => ({ ...st, selectedLabId: 'operacao-limite-dev' }));
  await ctrl.inspectLab('operacao-limite-dev');

  const tabHtmls = new Set();
  for (const tab of LAB_DETAIL_TABS) {
    ctrl.update((st) => ({ ...st, activeLabTab: tab }));
    const html = renderActiveSection(ctrl.getState());
    assert.ok(!tabHtmls.has(html), `Tab ${tab} duplicated HTML`);
    tabHtmls.add(html);
  }
  assert.equal(tabHtmls.size, 12);

  // Filtro de execuções funciona
  await ctrl.navigateTo('executions', { force: true });
  ctrl.update((st) => setExecutionFilter(st, { status: 'RUNNING' }));
  const execHtml = renderActiveSection(ctrl.getState());
  assert.ok(execHtml.includes('operacao-limite-dev'));
  assert.ok(!execHtml.includes('eecd7e7d'));

  // Filtro de estrutura funciona
  await ctrl.navigateTo('structure', { force: true });
  ctrl.update((st) => setStructureFilter(st, { layer: 'platform' }));
  const structHtml = renderActiveSection(ctrl.getState());
  assert.ok(structHtml.includes('tools/platform'));
  assert.ok(!structHtml.includes('tools/labs'));

  // Filtro global de ambiente funciona em projetos
  await ctrl.navigateTo('projects', { force: true });
  ctrl.update((st) => setEnvironmentFilter(st, 'lab'));
  const projHtml = renderActiveSection(ctrl.getState());
  assert.ok(projHtml.includes('operacao-limite-lab'));
  assert.ok(!projHtml.includes('ExecutionInvestigation</a>'));

  assert.equal(escapeHtml('<img onerror="x">'), '&lt;img onerror=&quot;x&quot;&gt;');
});

test('Controller handles TTL cache, concurrent coalescing, stale responses, and preserves mutation errors', async () => {
  let clock = 1000;
  let calls = 0;
  const resolvers = [];

  const customAdapter = {
    id: 'test',
    environment: 'mock',
    clientContractVersion: CONTRACT_VERSION,
    invoke(action, _params, opts) {
      calls += 1;
      if (action === 'lab:rm' && opts?.confirmed) {
        return Promise.resolve({
          ok: false,
          schemaVersion: CONTRACT_VERSION,
          contractVersion: CONTRACT_VERSION,
          error: 'RESULT_EXPORT_REQUIRED_BEFORE_REMOVAL',
        });
      }
      return new Promise((resolve) => {
        resolvers.push(() =>
          resolve({
            ok: true,
            schemaVersion: CONTRACT_VERSION,
            contractVersion: CONTRACT_VERSION,
            data: { callNumber: calls },
          }),
        );
      });
    },
  };

  const ctrl = createEngineeringController({ adapter: customAdapter, now: () => clock });

  // Coalescing: 2 chamadas simultâneas para a mesma operação -> apenas 1 invoke
  const p1 = ctrl.invokeOperation('host:inventory', {}, { dataKey: 'hostInventory' });
  const p2 = ctrl.invokeOperation('host:inventory', {}, { dataKey: 'hostInventory' });
  assert.equal(calls, 1);
  resolvers.shift()();
  await Promise.all([p1, p2]);

  // Cache TTL: nova chamada dentro de 30s não dispara invoke
  clock += 5000;
  const cachedRes = await ctrl.invokeOperation('host:inventory', {}, { dataKey: 'hostInventory' });
  assert.equal(cachedRes.cached, true);
  assert.equal(calls, 1);

  // Resposta fora de ordem (force=true dispara seq 2; resposta antiga descartada como STALE)
  const slowOld = ctrl.invokeOperation('host:inventory', {}, { dataKey: 'hostInventory', force: true });
  const fastNew = ctrl.invokeOperation('host:inventory', {}, { dataKey: 'hostInventory', force: true });
  assert.equal(calls, 3);
  resolvers[1](); // resolve a mais nova primeiro
  resolvers[0](); // resolve a antiga depois
  const [resOld, resNew] = await Promise.all([slowOld, fastNew]);
  assert.equal(resOld.stale, true);
  assert.equal(resNew.ok, true);
  assert.equal(ctrl.getState().data.hostInventory.callNumber, 3);

  // Preservação de erro de mutação após refresh
  ctrl.update((st) => setActiveSection(st, 'settings')); // settings não tem loadSection pendente
  ctrl.update((st) => requestConfirmation(st, { action: 'lab:rm', label: 'Remover?', params: { name: 'lab-1' } }));
  await ctrl.executeConfirmedOperation();
  assert.equal(ctrl.getState().mutationFeedback.ok, false);
  assert.match(ctrl.getState().mutationFeedback.message, /RESULT_EXPORT_REQUIRED_BEFORE_REMOVAL/);
});

test('Mock adapter scenarios and Docker Desktop adapter handle unavailability and contract mismatch', async () => {
  const unavailableCtrl = createEngineeringController({ adapter: createMockAdapter({ scenario: 'unavailable' }) });
  await unavailableCtrl.navigateTo('overview');
  assert.ok(unavailableCtrl.getState().error.message.includes('indisponível'));

  const mismatchCtrl = createEngineeringController({ adapter: createMockAdapter({ scenario: 'contract-mismatch' }) });
  await mismatchCtrl.navigateTo('overview');
  assert.equal(mismatchCtrl.getState().contractStatus.compatible, false);

  // Docker Desktop adapter fora do Docker Desktop
  const ddOffline = createDockerDesktopAdapter({ ddClient: null });
  const offRes = await ddOffline.invoke('host:inventory');
  assert.equal(offRes.unavailable, true);

  // Docker Desktop adapter com ddClient simulado
  const ddMock = createDockerDesktopAdapter({
    ddClient: {
      extension: {
        host: {
          cli: {
            async exec(bin, args) {
              assert.equal(bin, 'ie-labs-bridge.sh');
              assert.equal(args[0], '--b64');
              return { parseJsonObject: () => ({ ok: true, schemaVersion: '2.0', data: { ok: 1 } }) };
            },
          },
        },
      },
    },
  });
  const okRes = await ddMock.invoke('host:inventory');
  assert.equal(okRes.ok, true);
  assert.equal(okRes.data.ok, 1);
});

test('Packaging integrity: engineering-ui has no ddClient refs and Dockerfile uses USER 1000', () => {
  const euiDir = path.resolve('integrations/engineering-ui');
  const walk = (dir) => {
    const files = [];
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) files.push(...walk(full));
      else if (entry.isFile()) files.push(full);
    }
    return files;
  };
  for (const f of walk(euiDir)) {
    const raw = fs.readFileSync(f, 'utf8');
    assert.ok(!raw.includes('window.ddClient'), `Found window.ddClient inside ${f}`);
  }

  const dockerfile = fs.readFileSync('integrations/docker-desktop-extension/Dockerfile', 'utf8');
  assert.ok(/^\s*USER\s+1000\b/m.test(dockerfile));
  assert.ok(!dockerfile.includes('.local/'));
});
