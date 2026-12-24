/**
 * @fileoverview Testes de segurança, contratos, confinamento de caminhos, truncamento
 * e wrapper POSIX sh da ponte `integrations/docker-desktop-extension/host-bridge.mjs`.
 */

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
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
  validateParamsFile,
  validateTarget,
} from '../../integrations/docker-desktop-extension/host-bridge.mjs';

test('host-bridge v0.3.0 negotiates contract versions and enforces 28-action allowlist', () => {
  assert.equal(CONTRACT_VERSION, '2.0');
  assert.equal(BRIDGE_VERSION, '0.3.0');
  assert.equal(Object.keys(ALLOWED_ACTIONS).length, 29);

  const v1 = buildAllowedHostInvocation({ action: 'host:inventory', clientContractVersion: '1.0' });
  assert.equal(v1.ok, true);

  const v2 = buildAllowedHostInvocation({ action: 'host:inventory', clientContractVersion: '2.0' });
  assert.equal(v2.ok, true);

  const badVer = buildAllowedHostInvocation({ action: 'host:inventory', clientContractVersion: '9.0' });
  assert.equal(badVer.ok, false);
  assert.equal(badVer.blocked, true);
  assert.match(badVer.error, /CONTRACT_VERSION_MISMATCH/);

  const rmNoConfirm = buildAllowedHostInvocation({ action: 'lab:rm', params: { name: 'lab-1' } });
  assert.equal(rmNoConfirm.blocked, true);
  assert.equal(rmNoConfirm.effect, 'destructive');

  const openDry = buildAllowedHostInvocation({ action: 'lab:open', params: { name: 'lab-1' } });
  assert.equal(openDry.ok, true);

  const openApplyNoConfirm = buildAllowedHostInvocation({ action: 'lab:open', params: { name: 'lab-1', apply: true } });
  assert.equal(openApplyNoConfirm.blocked, true);
  assert.equal(openApplyNoConfirm.error, 'CONFIRMATION_REQUIRED:lab:open');

  const openApplyConfirm = buildAllowedHostInvocation({ action: 'lab:open', params: { name: 'lab-1', apply: true }, confirmed: true });
  assert.equal(openApplyConfirm.ok, true);
  assert.ok(openApplyConfirm.argv.includes('--apply'));
});

test('validateTarget and validateParamsFile confine paths and block symlink escapes', () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'ie-bridge-conf-'));
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'ie-bridge-out-'));
  const linkPath = path.join(base, 'escape-link');
  const prevRoot = process.env.IE_AUTHORIZED_LAB_PARAMS_ROOT;

  try {
    fs.writeFileSync(path.join(outside, 'secret.json'), '{"ok":true}');
    fs.symlinkSync(outside, linkPath);

    assert.throws(() => validateTarget('/etc/passwd', [base]), /TARGET_OUTSIDE_AUTHORIZED_ROOTS/);
    assert.throws(() => validateTarget('../escape', [base]), /INVALID_TARGET_PATH/);
    assert.throws(() => validateTarget(path.join(linkPath, 'secret.json'), [base]), /SYMLINK_ESCAPE_BLOCKED/);

    process.env.IE_AUTHORIZED_LAB_PARAMS_ROOT = base;
    fs.writeFileSync(path.join(base, 'ok.json'), '{"template":"single-repo-development"}');
    const validParams = validateParamsFile('ok.json');
    assert.equal(validParams, fs.realpathSync(path.join(base, 'ok.json')));

    assert.throws(() => validateParamsFile('ok.txt'), /PARAMS_FILE_MUST_BE_JSON/);
    assert.throws(() => validateParamsFile(path.join(linkPath, 'secret.json')), /SYMLINK_ESCAPE_BLOCKED/);
  } finally {
    if (prevRoot === undefined) delete process.env.IE_AUTHORIZED_LAB_PARAMS_ROOT;
    else process.env.IE_AUTHORIZED_LAB_PARAMS_ROOT = prevRoot;
    fs.rmSync(base, { recursive: true, force: true });
    fs.rmSync(outside, { recursive: true, force: true });
  }
});

test('lab:plan and lab:create support parameterized templates with simulated runner', () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'ie-bridge-tpl-'));
  const prevRoot = process.env.IE_AUTHORIZED_LAB_PARAMS_ROOT;
  try {
    process.env.IE_AUTHORIZED_LAB_PARAMS_ROOT = base;
    fs.writeFileSync(path.join(base, 'parameters.json'), '{"template":"single-repo-development"}');

    const res = invokeExtensionAction(
      {
        action: 'lab:plan',
        params: {
          template: 'single-repo-development',
          name: 'operacao-limite-dev',
          paramsFile: 'parameters.json',
          params: { PRIMARY_BASE_REF: 'main' },
        },
      },
      {
        runCmd: (_cmd, args) => ({
          status: 0,
          stdout: JSON.stringify({ ok: true, argvSeen: args }),
          stderr: '',
        }),
      },
    );
    assert.equal(res.ok, true);
    assert.ok(res.data.argvSeen.includes('--params-file'));
    assert.ok(res.data.argvSeen.includes('PRIMARY_BASE_REF=main'));
  } finally {
    if (prevRoot === undefined) delete process.env.IE_AUTHORIZED_LAB_PARAMS_ROOT;
    else process.env.IE_AUTHORIZED_LAB_PARAMS_ROOT = prevRoot;
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('invokeExtensionAction truncates large JSON safely without corrupting envelope', () => {
  const largePayload = JSON.stringify({
    status: 'PASS',
    summary: { PASS: 10 },
    items: Array.from({ length: 40 }, (_, i) => ({ id: i, text: 'ação-utf8-✓' })),
  });
  const res = invokeExtensionAction(
    { action: 'host:inventory' },
    {
      maxOutputBytes: 120,
      runCmd: () => ({ status: 0, stdout: largePayload, stderr: '' }),
    },
  );
  assert.equal(res.ok, true);
  assert.equal(res.truncated, true);
  assert.equal(res.data.truncated, true);
  assert.equal(res.data.status, 'PASS');
  assert.ok(typeof res.data.preview === 'string');
});

test('dev:project-baseline and dev:waves-status return structured baseline without personal path leaks', () => {
  const baseline = invokeExtensionAction({ action: 'dev:project-baseline' });
  assert.equal(baseline.ok, true);
  assert.equal(baseline.effect, 'read');
  assert.equal(baseline.data.name, 'execution-investigation');
  assert.ok(Array.isArray(baseline.data.treeNodes));
  assert.ok(!JSON.stringify(baseline).includes('/home/'));

  const waves = invokeExtensionAction({ action: 'dev:waves-status' });
  assert.equal(waves.ok, true);
  assert.equal(waves.data.waves.length, 10);
  assert.equal(waves.data.waves[0].id, 'wave-0');
});

test('ie-labs-bridge.sh resolves REPO_ROOT portably and fails cleanly when unconfigured', () => {
  const scriptPath = path.resolve('integrations/docker-desktop-extension/host/ie-labs-bridge.sh');
  const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), 'ie-sh-home-'));
  try {
    // 1) Sem configuração: deve retornar REPO_ROOT_NOT_CONFIGURED (sem fallback hardcoded)
    const unconf = spawnSync('sh', [scriptPath], {
      env: { PATH: process.env.PATH, HOME: tmpHome, XDG_CONFIG_HOME: path.join(tmpHome, '.config') },
      encoding: 'utf8',
    });
    assert.equal(unconf.status, 1);
    const parsedErr = JSON.parse(unconf.stdout.trim());
    assert.equal(parsedErr.error, 'REPO_ROOT_NOT_CONFIGURED');

    // 2) Via arquivo XDG repo-root apontando para este repositório
    const cfgDir = path.join(tmpHome, '.config', 'execution-investigation');
    fs.mkdirSync(cfgDir, { recursive: true });
    fs.writeFileSync(path.join(cfgDir, 'repo-root'), `${process.cwd()}\n`);

    const payloadB64 = Buffer.from(JSON.stringify({ action: 'dev:waves-status' }), 'utf8').toString('base64');
    const okRes = spawnSync('sh', [scriptPath, '--b64', payloadB64], {
      env: { PATH: process.env.PATH, HOME: tmpHome, XDG_CONFIG_HOME: path.join(tmpHome, '.config') },
      encoding: 'utf8',
    });
    assert.equal(okRes.status, 0);
    const parsedOk = JSON.parse(okRes.stdout.trim());
    assert.equal(parsedOk.ok, true);
    assert.equal(parsedOk.action, 'dev:waves-status');
  } finally {
    fs.rmSync(tmpHome, { recursive: true, force: true });
  }
});
