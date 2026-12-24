/**
 * @fileoverview Gerenciamento seguro e não bloqueante do daemon `sandboxd` (`sbx daemon`).
 *
 * Regras operacionais:
 * - Sempre verifica o estado prévio antes de tentar iniciar.
 * - Utiliza `sbx daemon start --detach --no-input` quando suportado (evitando bloqueio em foreground).
 * - Aplica timeouts configuráveis e tentativas limitadas sem loops indefinidos.
 * - Nunca interrompe daemons que já estavam em execução antes da chamada.
 */

import { spawnSync } from 'node:child_process';

function defaultRunCmd(cmd, args, opts = {}) {
  const res = spawnSync(cmd, args, {
    encoding: 'utf8',
    timeout: opts.timeoutMs ?? 8000,
    input: opts.input,
  });
  return {
    status: typeof res.status === 'number' ? res.status : null,
    stdout: res.stdout || '',
    stderr: res.stderr || '',
    error: res.error || null,
    timedOut: Boolean(res.error && res.error.code === 'ETIMEDOUT'),
  };
}

/**
 * Consulta o estado atual do daemon SBX sem bloquear.
 *
 * @param {{ sbxBin?: string, runCmd?: Function, timeoutMs?: number }} [options]
 */
export function checkDaemonStatus(options = {}) {
  const sbxBin = options.sbxBin || 'sbx';
  const runCmd = options.runCmd || defaultRunCmd;
  const timeoutMs = options.timeoutMs ?? 5000;

  const res = runCmd(sbxBin, ['daemon', 'status', '--no-input'], { timeoutMs });
  const raw = `${res.stdout}\n${res.stderr}`.trim();
  const running =
    res.status === 0 &&
    /\b(running|healthy|connected)\b/i.test(raw) &&
    !/\bstopped\b/i.test(raw);
  const stopped = /\bstopped\b|not connected|not running/i.test(raw);

  return {
    ok: running,
    running,
    stopped: !running && (stopped || res.status !== 0),
    timedOut: Boolean(res.timedOut),
    exitCode: res.status,
    raw,
    error: res.error ? res.error.message || res.error.code : null,
  };
}

/**
 * Verifica se a versão instalada de `sbx daemon start` suporta `--detach`.
 *
 * @param {{ sbxBin?: string, runCmd?: Function, timeoutMs?: number }} [options]
 */
export function supportsDaemonDetach(options = {}) {
  const sbxBin = options.sbxBin || 'sbx';
  const runCmd = options.runCmd || defaultRunCmd;
  const res = runCmd(sbxBin, ['daemon', 'start', '--help'], { timeoutMs: options.timeoutMs ?? 5000 });
  const text = `${res.stdout}\n${res.stderr}`;
  return /--detach\b/.test(text);
}

/**
 * Inicia o daemon SBX em modo não bloqueante (`--detach`), respeitando estado prévio e limites.
 *
 * @param {{
 *   sbxBin?: string,
 *   runCmd?: Function,
 *   timeoutMs?: number,
 *   maxRetries?: number,
 *   policy?: string|null
 * }} [options]
 */
export function startDaemonDetached(options = {}) {
  const sbxBin = options.sbxBin || 'sbx';
  const runCmd = options.runCmd || defaultRunCmd;
  const timeoutMs = options.timeoutMs ?? 10000;
  const maxRetries = Math.max(1, Math.min(5, Number(options.maxRetries ?? 3)));

  const pre = checkDaemonStatus({ sbxBin, runCmd, timeoutMs });
  if (pre.running) {
    return {
      ok: true,
      alreadyRunning: true,
      startedByTool: false,
      attempts: 0,
      status: pre,
    };
  }

  if (!supportsDaemonDetach({ sbxBin, runCmd, timeoutMs })) {
    return {
      ok: false,
      alreadyRunning: false,
      startedByTool: false,
      attempts: 0,
      reason: 'DAEMON_DETACH_UNSUPPORTED',
      error: 'sbx daemon start não suporta --detach nesta versão; inicialização automática bloqueada para evitar travamento em foreground.',
    };
  }

  const args = ['daemon', 'start', '--detach', '--no-input'];
  if (options.policy && /^(allow-all|balanced|deny-all)$/.test(options.policy)) {
    args.push('--policy', options.policy);
  }

  let lastStatus = pre;
  for (let attempt = 1; attempt <= maxRetries; attempt += 1) {
    const startRes = runCmd(sbxBin, args, { timeoutMs });
    if (startRes.timedOut) {
      return {
        ok: false,
        alreadyRunning: false,
        startedByTool: false,
        attempts: attempt,
        reason: 'DAEMON_START_TIMEOUT',
        error: 'Tempo limite excedido ao iniciar o daemon SBX.',
      };
    }

    lastStatus = checkDaemonStatus({ sbxBin, runCmd, timeoutMs });
    if (lastStatus.running) {
      return {
        ok: true,
        alreadyRunning: false,
        startedByTool: true,
        attempts: attempt,
        status: lastStatus,
      };
    }
  }

  return {
    ok: false,
    alreadyRunning: false,
    startedByTool: false,
    attempts: maxRetries,
    reason: 'DAEMON_START_FAILED',
    status: lastStatus,
    error: lastStatus.raw || lastStatus.error || 'Daemon SBX não ficou disponível após as tentativas configuradas.',
  };
}

/**
 * Encerra com segurança apenas um daemon iniciado pela própria ferramenta.
 *
 * @param {{ sbxBin?: string, runCmd?: Function, startedByTool?: boolean, timeoutMs?: number }} [options]
 */
export function stopDaemonIfOwned(options = {}) {
  if (!options.startedByTool) {
    return {
      ok: true,
      stopped: false,
      reason: 'NOT_OWNED_BY_TOOL',
    };
  }
  const sbxBin = options.sbxBin || 'sbx';
  const runCmd = options.runCmd || defaultRunCmd;
  const res = runCmd(sbxBin, ['daemon', 'stop', '--no-input'], { timeoutMs: options.timeoutMs ?? 8000 });
  return {
    ok: res.status === 0,
    stopped: res.status === 0,
    exitCode: res.status,
    stdout: res.stdout.trim(),
    stderr: res.stderr.trim(),
  };
}

/**
 * Consulta logs recentes do daemon SBX.
 *
 * @param {{ sbxBin?: string, runCmd?: Function, tail?: number, timeoutMs?: number }} [options]
 */
export function getDaemonLogs(options = {}) {
  const sbxBin = options.sbxBin || 'sbx';
  const runCmd = options.runCmd || defaultRunCmd;
  const tail = Math.max(1, Math.min(1000, Number(options.tail ?? 100)));
  const res = runCmd(sbxBin, ['daemon', 'logs', '-n', String(tail), '--no-input'], {
    timeoutMs: options.timeoutMs ?? 8000,
  });
  return {
    ok: res.status === 0 && !res.timedOut,
    exitCode: res.status,
    timedOut: Boolean(res.timedOut),
    tail,
    logs: res.stdout || res.stderr || '',
  };
}
