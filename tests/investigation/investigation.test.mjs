/**
 * @fileoverview Testes isolados de `tools/investigation/` em `os.tmpdir()`.
 */

import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { collectInvestigationEvidence } from '../../tools/investigation/collector.mjs';
import { writeInvestigationReport } from '../../tools/investigation/report.mjs';

function snapshotDir(dir) {
  const out = {};
  for (const name of fs.readdirSync(dir).sort()) {
    const full = path.join(dir, name);
    const st = fs.statSync(full);
    if (st.isDirectory()) Object.assign(out, snapshotDir(full));
    else if (st.isFile()) out[full] = crypto.createHash('sha256').update(fs.readFileSync(full)).digest('hex');
  }
  return out;
}

test('investigate collect + writeInvestigationReport writes only to outputDir, redacts secrets, and leaves target untouched', () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'eh-investigate-'));
  try {
    const targetWs = path.join(base, 'target-project');
    const outDir = path.join(base, 'out');
    const providerSrc = path.join(base, 'provider');
    fs.mkdirSync(targetWs, { recursive: true });
    fs.mkdirSync(providerSrc, { recursive: true });
    fs.writeFileSync(path.join(targetWs, 'AGENTS.md'), '# Target\n');

    const before = snapshotDir(targetWs);

    const evRes = collectInvestigationEvidence({
      workspace: targetWs,
      topic: 'bug access_token="supersecret123"',
      providerSourceRoot: providerSrc,
      homeDir: base,
    });
    assert.equal(evRes.ok, true);
    assert.equal(JSON.stringify(evRes.data).includes('supersecret123'), false);

    const repRes = writeInvestigationReport({
      evidence: evRes.data,
      outputDir: outDir,
      topic: 'sample-bug',
    });
    assert.equal(repRes.ok, true);
    assert.ok(fs.existsSync(repRes.evidencePath));
    assert.ok(fs.existsSync(repRes.markdownPath));
    const md = fs.readFileSync(repRes.markdownPath, 'utf8');
    assert.ok(md.includes('## 1. Evidências Observadas'));
    assert.ok(md.includes('## 2. Hipóteses'));
    assert.ok(md.includes('## 3. Passos de Reprodução'));
    assert.ok(md.includes('## 4. Verificação Final'));

    assert.deepEqual(snapshotDir(targetWs), before, 'Target workspace must remain completely untouched');
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});
