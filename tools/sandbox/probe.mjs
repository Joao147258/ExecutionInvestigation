/**
 * @fileoverview Sonda de pré-requisitos do host para Docker Sandboxes (`tools/sandbox/probe.mjs`).
 *
 * Opera em modo estritamente somente leitura. Suporta injeção de `probeCmd` e
 * `checkKvm` para testes determinísticos sem depender do hardware do host.
 */

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';

function defaultProbeCmd(cmd, args = ['--version']) {
  const res = spawnSync(cmd, args, { encoding: 'utf8', timeout: 4000 });
  if (res.error) {
    return {
      present: false,
      version: null,
      status: res.error.code || 'NOT_FOUND',
    };
  }
  const firstLine = `${res.stdout || ''}\n${res.stderr || ''}`.trim().split(/\r?\n/)[0] || '';
  return {
    present: res.status === 0,
    version: firstLine || null,
    status: res.status === 0 ? 'OK' : `EXIT_${res.status}`,
  };
}

function defaultCheckKvm() {
  if (!fs.existsSync('/dev/kvm')) {
    return { present: false, readable: false, writable: false };
  }
  let readable = false;
  let writable = false;
  try {
    fs.accessSync('/dev/kvm', fs.constants.R_OK);
    readable = true;
  } catch {
    readable = false;
  }
  try {
    fs.accessSync('/dev/kvm', fs.constants.W_OK);
    writable = true;
  } catch {
    writable = false;
  }
  return { present: true, readable, writable };
}

/**
 * Inspeciona OS, arquitetura, Node.js, Git, Docker, Compose, `sbx` e `/dev/kvm`.
 *
 * @param {{ sbxBin?: string, probeCmd?: Function, checkKvm?: Function }} [options]
 * @returns {object}
 */
export function probeSandboxHost(options = {}) {
  const sbxBin = options.sbxBin || 'sbx';
  const probeCmd = options.probeCmd || defaultProbeCmd;
  const checkKvm = options.checkKvm || defaultCheckKvm;

  const platform = options.platform || os.platform();
  const arch = os.arch();
  const node = { present: true, version: process.version };
  const git = probeCmd('git', ['--version']);
  const docker = probeCmd('docker', ['--version']);
  const compose = probeCmd('docker', ['compose', 'version']);
  const sbx = probeCmd(sbxBin, ['--version']);
  const kvm = checkKvm();

  if (platform === 'win32') {
    return {
      ok: false,
      status: 'BLOCKED',
      readiness: 'WSL2_REQUIRED',
      os: { platform, release: os.release(), arch },
      runtimes: { node, git, docker, compose, sbx },
      kvm,
      sbxDaemonReachable: false,
      sbxSignedIn: false,
      missing: ['RUN_INSIDE_WSL2'],
      recommendation: 'Instale o WSL2 (wsl --install -d Ubuntu), clone o repositorio dentro do filesystem Linux do WSL2 (ex.: ~/ExecutionInvestigation) e execute diretamente no terminal Linux do WSL2.',
    };
  }

  let sbxDaemonReachable = false;
  let sbxSignedIn = false;
  if (sbx.present) {
    const lsRes = probeCmd(sbxBin, ['ls']);
    sbxDaemonReachable = lsRes.present;
    if (lsRes.present) {
      sbxSignedIn = true;
    } else if (lsRes.version && !/not signed in|daemon/i.test(lsRes.version)) {
      sbxSignedIn = true;
    }
  }

  let readiness = 'READY';
  const missing = [];
  if (!sbx.present) {
    readiness = 'MISSING_SBX';
    missing.push('SBX_CLI_NOT_INSTALLED');
  } else if (platform === 'linux' && (!kvm.present || !kvm.readable || !kvm.writable)) {
    readiness = 'MISSING_KVM';
    missing.push('KVM_NOT_ACCESSIBLE');
  } else if (!sbxDaemonReachable) {
    readiness = 'DAEMON_OR_AUTH_REQUIRED';
    missing.push('SBX_DAEMON_OR_LOGIN_REQUIRED');
  }

  return {
    ok: readiness === 'READY',
    status: readiness === 'READY' ? 'PASS' : 'BLOCKED',
    readiness,
    os: { platform, release: os.release(), arch },
    runtimes: { node, git, docker, compose, sbx },
    kvm,
    sbxDaemonReachable,
    sbxSignedIn,
    missing,
  };
}
