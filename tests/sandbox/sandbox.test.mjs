/**
 * @fileoverview Testes da feature `tools/sandbox/` e integração SBX (`tests/sandbox/sandbox.test.mjs`).
 */

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  checkDaemonStatus,
  classifySbxError,
  createMockSbxBackend,
  diagnoseSandboxHost,
  formatSandboxDoctorHuman,
  listSandboxProfiles,
  planSandbox,
  probeSandboxHost,
  resolveSbxExecutable,
  startDaemonDetached,
  stopDaemonIfOwned,
  verifySandboxConfigs,
} from '../../tools/sandbox/index.mjs';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

test('listSandboxProfiles and verifySandboxConfigs pass on ExecutionInvestigation', () => {
  const listRes = listSandboxProfiles({ target: REPO_ROOT });
  assert.equal(listRes.ok, true);
  assert.ok(listRes.baseManifest);
  const names = listRes.profiles.map((p) => p.name);
  assert.ok(names.includes('essential'));
  assert.ok(names.includes('full'));

  const verRes = verifySandboxConfigs({ target: REPO_ROOT });
  assert.equal(verRes.status, 'PASS', JSON.stringify(verRes));
  assert.ok(verRes.checkedFiles >= 4);
});

test('verifySandboxConfigs catches missing agent, writableEnvFiles: true, and sensitive mounts', () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'ie-sbx-neg-'));
  try {
    fs.mkdirSync(path.join(base, 'sandbox'), { recursive: true });
    fs.writeFileSync(
      path.join(base, 'sandbox', 'sbxenv.yaml'),
      'schemaVersion: "1"\nname: bad\nworkspace: $HOME\nsandboxOptions:\n  writableEnvFiles: true\n',
    );
    const res = verifySandboxConfigs({ target: base });
    assert.equal(res.status, 'FAIL');
    const rules = new Set(res.errors.map((e) => e.rule));
    assert.ok(rules.has('SBX_AGENT_REQUIRED'));
    assert.ok(rules.has('SBX_WRITABLE_ENV_FILES_FORBIDDEN'));
    assert.ok(rules.has('SBX_SENSITIVE_HOST_MOUNT_FORBIDDEN'));
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('probeSandboxHost and planSandbox return BLOCKED when sbx binary is missing', () => {
  const probe = probeSandboxHost({
    sbxBin: 'nonexistent-sbx-binary-xyz',
    probeCmd: (cmd) => (cmd === 'nonexistent-sbx-binary-xyz'
      ? { present: false, version: null, status: 'ENOENT' }
      : { present: true, version: '1.0', status: 'OK' }),
    checkKvm: () => ({ present: true, readable: true, writable: true }),
  });
  assert.equal(probe.status, 'BLOCKED');
  assert.equal(probe.readiness, 'MISSING_SBX');

  const planRes = planSandbox({
    target: REPO_ROOT,
    profile: 'essential',
    sbxBin: 'nonexistent-sbx-binary-xyz',
    probeCmd: () => ({ present: false, version: null, status: 'ENOENT' }),
    checkKvm: () => ({ present: true, readable: true, writable: true }),
  });
  assert.equal(planRes.status, 'BLOCKED');
  assert.equal(planRes.blockReason, 'SBX_CLI_NOT_INSTALLED');
});

test('probeSandboxHost blocks native win32 and instructs running inside WSL2', () => {
  const winProbe = probeSandboxHost({
    platform: 'win32',
    probeCmd: () => ({ present: true, version: '1.0', status: 'OK' }),
    checkKvm: () => ({ present: false, readable: false, writable: false }),
  });
  assert.equal(winProbe.ok, false);
  assert.equal(winProbe.status, 'BLOCKED');
  assert.equal(winProbe.readiness, 'WSL2_REQUIRED');
  assert.ok(winProbe.missing.includes('RUN_INSIDE_WSL2'));
  assert.match(winProbe.recommendation, /WSL2/);
});

test('dev-base.mjs sandbox verify and shellcheck on tools/sandbox/provisioning/*.sh pass', () => {
  const cliRes = spawnSync(
    process.execPath,
    ['bin/dev-base.mjs', 'sandbox', 'verify', '--target', REPO_ROOT, '--json'],
    { cwd: REPO_ROOT, encoding: 'utf8' },
  );
  assert.equal(cliRes.status, 0, cliRes.stdout + cliRes.stderr);
  const parsed = JSON.parse(cliRes.stdout);
  assert.equal(parsed.status, 'PASS');

  const shRes = spawnSync('shellcheck', [
    path.join(REPO_ROOT, 'tools/sandbox/provisioning/sbx-bootstrap.sh'),
    path.join(REPO_ROOT, 'tools/sandbox/provisioning/provision-essential.sh'),
    path.join(REPO_ROOT, 'tools/sandbox/provisioning/provision-full.sh'),
  ], { encoding: 'utf8' });
  assert.equal(shRes.status, 0, shRes.stdout + shRes.stderr);
});

test('resolveSbxExecutable follows precedence and detects root context mismatch without reinstalling', () => {
  const missingRes = resolveSbxExecutable({
    env: {},
    pathEnv: '/usr/bin',
    homeDir: '/tmp/no-sbx-home',
    uid: 1000,
    existsSync: () => false,
    isExecutable: () => false,
  });
  assert.equal(missingRes.ok, false);
  assert.equal(missingRes.status, 'NOT_INSTALLED');

  const rootMismatch = resolveSbxExecutable({
    env: { SUDO_USER: 'devuser' },
    pathEnv: '/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin',
    homeDir: '/root',
    uid: 0,
    existsSync: () => false,
    isExecutable: () => false,
  });
  assert.equal(rootMismatch.ok, false);
  assert.equal(rootMismatch.status, 'ROOT_CONTEXT_MISMATCH');
  assert.match(rootMismatch.recommendation, /Não reinstale o SBX como root/i);

  const outsidePath = resolveSbxExecutable({
    env: {},
    pathEnv: '/usr/bin',
    homeDir: '/tmp/user-home',
    uid: 1000,
    existsSync: (p) => p === '/tmp/user-home/.local/bin/sbx',
    isExecutable: (p) => p === '/tmp/user-home/.local/bin/sbx',
    statSync: () => ({ uid: 1000 }),
  });
  assert.equal(outsidePath.ok, true);
  assert.equal(outsidePath.status, 'FOUND_OUTSIDE_PATH');
  assert.equal(outsidePath.executablePath, '/tmp/user-home/.local/bin/sbx');
});

test('classifySbxError and diagnoseSandboxHost differentiate auth, daemon, permission, and version errors', () => {
  const authErr = classifySbxError(
    'authentication unavailable: user is not authenticated to Docker: no default account profile set: secret not found',
  );
  assert.equal(authErr.state, 'AUTH_REQUIRED');
  assert.match(authErr.guidance, /sbx login/);

  assert.equal(classifySbxError('Status: stopped (not connected)').state, 'DAEMON_STOPPED');
  assert.equal(classifySbxError('keychain / secret service unavailable').state, 'CREDENTIAL_STORE_UNAVAILABLE');
  assert.equal(classifySbxError('permission denied on /dev/kvm').state, 'PERMISSION_DENIED');
  assert.equal(classifySbxError('dial tcp: connection refused').state, 'NETWORK_UNAVAILABLE');
  assert.equal(classifySbxError('unsupported version protocol mismatch').state, 'UNSUPPORTED_VERSION');

  const authDiag = diagnoseSandboxHost({
    sbxBin: '/usr/local/bin/sbx',
    existsSync: () => true,
    isExecutable: () => true,
    statSync: () => ({ uid: 1000 }),
    uid: 1000,
    checkKvm: () => ({ present: true, readable: true, writable: true }),
    runCmd: (_cmd, args) => {
      if (args[0] === 'daemon' && args[1] === 'status') {
        return { status: 0, stdout: 'Status: running\n', stderr: '' };
      }
      if (args[0] === 'diagnose') {
        return {
          status: 1,
          stdout: JSON.stringify({
            checks: [{ id: 'authentication', status: 'fail', message: 'authentication unavailable: secret not found' }],
          }),
          stderr: '',
        };
      }
      return { status: 0, stdout: 'v0.57.0\n', stderr: '' };
    },
  });
  assert.equal(authDiag.ok, false);
  assert.equal(authDiag.operationalState, 'AUTH_REQUIRED');
  assert.match(formatSandboxDoctorHuman(authDiag), /AUTH_REQUIRED/);
});

test('startDaemonDetached uses --detach non-blocking, respects maxRetries, and stopDaemonIfOwned only stops owned daemons', () => {
  const already = startDaemonDetached({
    runCmd: () => ({ status: 0, stdout: 'Status: running\n', stderr: '' }),
  });
  assert.equal(already.ok, true);
  assert.equal(already.alreadyRunning, true);
  assert.equal(already.startedByTool, false);
  assert.equal(stopDaemonIfOwned({ startedByTool: already.startedByTool }).stopped, false);

  let statusCalls = 0;
  const started = startDaemonDetached({
    maxRetries: 2,
    runCmd: (_cmd, args) => {
      if (args[1] === 'status') {
        statusCalls += 1;
        return { status: statusCalls > 1 ? 0 : 1, stdout: statusCalls > 1 ? 'Status: running' : 'Status: stopped', stderr: '' };
      }
      if (args[1] === 'start' && args[2] === '--help') {
        return { status: 0, stdout: '  -d, --detach   Run daemon in background', stderr: '' };
      }
      if (args[1] === 'start' && args[2] === '--detach') {
        return { status: 0, stdout: 'started', stderr: '' };
      }
      if (args[1] === 'stop') {
        return { status: 0, stdout: 'stopped', stderr: '' };
      }
      return { status: 1, stdout: '', stderr: '' };
    },
  });
  assert.equal(started.ok, true);
  assert.equal(started.startedByTool, true);
  const stopOwned = stopDaemonIfOwned({
    startedByTool: true,
    runCmd: () => ({ status: 0, stdout: 'stopped', stderr: '' }),
  });
  assert.equal(stopOwned.stopped, true);

  const mock = createMockSbxBackend({ sandboxes: [{ name: 'sbx-1', status: 'running' }] });
  assert.equal(mock.list().sandboxes.length, 1);
  assert.equal(checkDaemonStatus({ runCmd: () => ({ status: 0, stdout: 'Status: stopped', stderr: '' }) }).stopped, true);
});

test('non-destructive read-only host probe executes cleanly via dev-base sandbox doctor', () => {
  const res = spawnSync(
    process.execPath,
    ['bin/dev-base.mjs', 'sandbox', 'doctor', '--json'],
    { cwd: REPO_ROOT, encoding: 'utf8', timeout: 15000 },
  );
  const parsed = JSON.parse(res.stdout || '{}');
  assert.equal(parsed.command, 'sandbox doctor');
  assert.ok(typeof parsed.operationalState === 'string' && parsed.operationalState.length > 0);
});

test('createMockSbxBackend publishPort validates loopback specs and rejects wildcard binds', () => {
  const mock = createMockSbxBackend({ sandboxes: [{ name: 'sbx-1', status: 'running' }] });
  const pub = mock.publishPort('sbx-1', '127.0.0.1:2222:2222/tcp4');
  assert.equal(pub.ok, true);
  assert.equal(pub.spec, '127.0.0.1:2222:2222/tcp4');
  assert.equal(mock.listPorts('sbx-1').ok, true);

  assert.throws(() => mock.publishPort('sbx-1', '0.0.0.0:2222:2222'), /UNSAFE_OR_INVALID_PORT_SPEC/);
  assert.throws(() => mock.publishPort('sbx-1', '2222;rm -rf /'), /UNSAFE_OR_INVALID_PORT_SPEC/);
});
