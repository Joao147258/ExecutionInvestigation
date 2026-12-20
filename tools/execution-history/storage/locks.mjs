/**
 * @fileoverview Coordenação por locks exclusivos em disco com verificação de PID e token.
 *
 * Responsabilidade:
 * Garantir exclusão mútua por conversa raiz e sobre recursos compartilhados
 * (registry e `latest.md`), evitando sobrescritas concorrentes entre janelas.
 *
 * Decisão arquitetural (§35):
 * Um lock aparentemente antigo (`mtimeMs > staleMs`) NÃO pode ser removido se o
 * processo proprietário (`pid`) ainda estiver vivo no sistema operacional. Além
 * disso, a liberação verifica o `token` gravado no arquivo para nunca remover
 * um lock adquirido posteriormente por outro processo.
 *
 * @see ./registry.mjs
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { ensurePrivateDir } from '../config.mjs';

function isPidAlive(pid) {
  if (typeof pid !== 'number' || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err.code === 'EPERM';
  }
}

/**
 * Executa `fn` sob lock exclusivo identificado por `lockKey` dentro de `stateDir/locks/`.
 *
 * @template T
 * @param {string} stateDir Diretório de estado operacional.
 * @param {string} lockKey Chave lógica do lock (ex.: `conv-<id>` ou `registry`).
 * @param {() => T} fn Operação protegida.
 * @param {{ staleMs?: number, retryMs?: number, maxWaitMs?: number }} [options]
 * @returns {T}
 */
export function withLock(stateDir, lockKey, fn, options = {}) {
  const locksDir = path.join(stateDir, 'locks');
  ensurePrivateDir(locksDir);
  const safeKey = String(lockKey).replace(/[^a-zA-Z0-9._-]/g, '_');
  const lockPath = path.join(locksDir, `${safeKey}.lock`);
  const staleMs = options.staleMs ?? 60_000;
  const maxWaitMs = options.maxWaitMs ?? 1500;
  const stepMs = options.retryMs ?? 25;
  const nowFn = typeof options.now === 'function' ? options.now : () => Date.now();
  const token = crypto.randomBytes(8).toString('hex');
  const start = nowFn();
  const sab = new SharedArrayBuffer(4);
  const int32 = new Int32Array(sab);

  let acquired = false;
  while (true) {
    try {
      const fd = fs.openSync(lockPath, 'wx', 0o600);
      try {
        fs.writeFileSync(
          fd,
          JSON.stringify({ pid: process.pid, token, lockKey: safeKey, acquiredAt: nowFn() }),
        );
      } finally {
        fs.closeSync(fd);
      }
      acquired = true;
      break;
    } catch (err) {
      if (err.code !== 'EEXIST') throw err;

      // Inspeciona lock existente para verificar se está órfão/corrompido ou se pertence a processo morto e expirou.
      try {
        const stat = fs.statSync(lockPath);
        const ageMs = nowFn() - stat.mtimeMs;
        const raw = fs.readFileSync(lockPath, 'utf8');
        let info = null;
        let corruptOrEmpty = raw.trim().length === 0;
        if (!corruptOrEmpty) {
          try {
            info = JSON.parse(raw);
          } catch {
            corruptOrEmpty = true;
          }
        }
        if (ageMs > staleMs && (corruptOrEmpty || !isPidAlive(info?.pid))) {
          fs.unlinkSync(lockPath);
          continue;
        }
      } catch {
        // Outro processo pode ter liberado entre stat e read.
      }

      const elapsed = nowFn() - start;
      if (elapsed >= maxWaitMs) {
        throw new Error(`LOCK_CONTENTION:${safeKey}`);
      }
      Atomics.wait(int32, 0, 0, Math.min(stepMs, maxWaitMs - elapsed));
    }
  }

  if (!acquired) {
    throw new Error(`LOCK_CONTENTION:${safeKey}`);
  }

  try {
    return fn();
  } finally {
    try {
      const current = JSON.parse(fs.readFileSync(lockPath, 'utf8'));
      if (current?.token === token) {
        fs.unlinkSync(lockPath);
      }
    } catch {
      // Lock já removido ou ilegível.
    }
  }
}

/**
 * Alias semântico para lock por raiz/conversa.
 */
export function withRootLock(stateDir, lockKey, fn, options) {
  return withLock(stateDir, lockKey, fn, options);
}
