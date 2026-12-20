/**
 * @fileoverview Primitivas determinísticas de hashing e escrita atômica de arquivos individuais.
 *
 * Responsabilidade:
 * Fornecer serialização JSON canônica (chaves ordenadas), cálculo SHA-256 e
 * substituição atômica de arquivo via arquivo temporário irmão + `fsync` + `rename`.
 *
 * Fundamento (§34):
 * A atomicidade de um arquivo individual não garante consistência transacional
 * entre central, espelho, registry e `latest.md`. Essa coordenação é garantida
 * pelas camadas de registry, lock e reconciliação.
 *
 * @see ./locks.mjs
 * @see ./registry.mjs
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { ensurePrivateDir } from '../config.mjs';

/**
 * Serializa qualquer valor JSON-compatível com chaves de objeto ordenadas recursivamente.
 *
 * @param {unknown} value
 * @returns {string}
 */
export function canonicalStringify(value) {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalStringify(item)).join(',')}]`;
  }
  const keys = Object.keys(value).sort();
  const entries = keys
    .filter((k) => value[k] !== undefined)
    .map((k) => `${JSON.stringify(k)}:${canonicalStringify(value[k])}`);
  return `{${entries.join(',')}}`;
}

/**
 * Calcula digest SHA-256 hexadecimal de uma string UTF-8 ou Buffer.
 *
 * @param {string|Buffer} input
 * @returns {string}
 */
export function sha256Hex(input) {
  return crypto.createHash('sha256').update(input).digest('hex');
}

/**
 * Grava arquivo atomicamente criando um temporário irmão no mesmo diretório,
 * executando `fsync` antes de `renameSync` e aplicando permissões `0o600`.
 *
 * @param {string} filePath Caminho final de destino.
 * @param {string} content Conteúdo UTF-8.
 * @param {number} [mode=0o600] Permissão POSIX.
 */
export function atomicWriteFile(filePath, content, mode = 0o600) {
  const dir = path.dirname(filePath);
  ensurePrivateDir(dir);
  const token = crypto.randomBytes(6).toString('hex');
  const tmpPath = path.join(dir, `.${path.basename(filePath)}.tmp.${process.pid}.${token}`);
  const fd = fs.openSync(tmpPath, 'w', mode);
  try {
    fs.writeFileSync(fd, content, 'utf8');
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  fs.renameSync(tmpPath, filePath);
  try {
    fs.chmodSync(filePath, mode);
  } catch {
    // Ignora em filesystems sem suporte POSIX.
  }
}

/**
 * Lê e faz parse JSON de um arquivo existente, ou retorna `null` se não existir.
 *
 * @param {string} filePath
 * @returns {any|null}
 */
export function readJsonIfExists(filePath) {
  if (!fs.existsSync(filePath)) return null;
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}
