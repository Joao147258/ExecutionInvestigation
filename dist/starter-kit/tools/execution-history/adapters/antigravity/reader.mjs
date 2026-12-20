/**
 * @fileoverview Leitura resiliente, somente leitura e confinada das fontes do Antigravity CLI.
 *
 * Responsabilidade:
 * Selecionar a melhor fonte disponível segundo a precedência do contrato (§22):
 * `transcript_full.jsonl` -> `chunks/transcript_full/` -> `transcript.jsonl` -> `chunks/transcript/`,
 * reconstruindo chunks em bytes antes de decodificar UTF-8 e verificando estabilidade
 * diante de escrita concorrente pelo provedor.
 *
 * Fundamento:
 * O provedor pode dividir arquivos em chunks de 100 KB no meio de um caractere UTF-8
 * multibyte ou estar escrevendo durante o disparo do hook `Stop`. Ler chunks como
 * `Buffer` antes de `toString('utf8')` evita corrupção de caracteres; comparar tamanho
 * e SHA-256 entre duas leituras breves detecta instabilidade concorrente.
 *
 * Invariantes:
 * - Nunca modifica, move ou trunca fontes originais.
 * - Nunca coleta simultaneamente duas representações equivalentes do mesmo transcript.
 * - Evidências complementares (`steps/<N>/output.txt`) são estritamente confinadas ao
 *   diretório `steps/` da sessão autorizada, rejeitando symlinks externos.
 *
 * @see ../../discovery.mjs
 * @see ../../../specs/EVIDENCE.md
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { isInsideDir, safeRealpath } from '../../contracts/types.mjs';
import { resolveSessionDirs } from './discovery.mjs';

const DEFAULT_MAX_BYTES = 50 * 1024 * 1024;
const DEFAULT_MAX_COMPLEMENTARY_BYTES = 512 * 1024;

function readStableFileBuffer(filePath, maxBytes) {
  let buf1 = fs.readFileSync(filePath);
  const st1 = fs.statSync(filePath);
  const truncatedByLimit = buf1.byteLength > maxBytes;
  if (truncatedByLimit) buf1 = buf1.subarray(0, maxBytes);
  const sha1 = crypto.createHash('sha256').update(buf1).digest('hex');

  const st2 = fs.statSync(filePath);
  if (st1.size === st2.size && st1.mtimeMs === st2.mtimeMs) {
    return { buffer: buf1, sha256: sha1, totalFileBytes: st1.size, truncatedByLimit, stable: true };
  }

  let buf2 = fs.readFileSync(filePath);
  if (buf2.byteLength > maxBytes) buf2 = buf2.subarray(0, maxBytes);
  const sha2 = crypto.createHash('sha256').update(buf2).digest('hex');
  return {
    buffer: buf2,
    sha256: sha2,
    totalFileBytes: st2.size,
    truncatedByLimit,
    stable: sha1 === sha2,
  };
}

function reconstructChunksBuffer(chunksDir, maxBytes) {
  const limitations = [];
  const files = fs
    .readdirSync(chunksDir)
    .filter((f) => /^\d+\.jsonl$/.test(f))
    .sort((a, b) => Number.parseInt(a, 10) - Number.parseInt(b, 10));

  if (files.length === 0) {
    return null;
  }

  const buffers = [];
  let totalBytes = 0;
  let expectedIndex = 0;
  const usedFiles = [];

  for (const file of files) {
    const idx = Number.parseInt(file, 10);
    while (expectedIndex < idx) {
      limitations.push(`MISSING_CHUNK:${String(expectedIndex).padStart(8, '0')}.jsonl`);
      expectedIndex += 1;
    }
    expectedIndex = idx + 1;

    const fullPath = path.join(chunksDir, file);
    const buf = fs.readFileSync(fullPath);
    if (totalBytes + buf.byteLength > maxBytes) {
      const remaining = Math.max(0, maxBytes - totalBytes);
      if (remaining > 0) buffers.push(buf.subarray(0, remaining));
      limitations.push(`BYTE_LIMIT_EXCEEDED:${maxBytes}`);
      usedFiles.push(fullPath);
      break;
    }
    buffers.push(buf);
    totalBytes += buf.byteLength;
    usedFiles.push(fullPath);
  }

  const merged = Buffer.concat(buffers);
  const sha256 = crypto.createHash('sha256').update(merged).digest('hex');
  return {
    buffer: merged,
    sha256,
    totalFileBytes: merged.byteLength,
    usedFiles,
    limitations,
  };
}

/**
 * Lê a melhor fonte disponível para uma sessão, registrando fontes usadas e omitidas.
 *
 * @param {{
 *   providerSourceRoot?: string,
 *   sessionId: string,
 *   explicitTranscriptPath?: string|null,
 *   limits?: { maxBytes?: number }
 * }} params
 */
export function readSessionSources({
  providerSourceRoot,
  sessionId,
  explicitTranscriptPath = null,
  limits = {},
}) {
  const maxBytes = limits.maxBytes ?? DEFAULT_MAX_BYTES;
  const limitations = [];
  const usedSources = [];
  const omittedSources = [];

  let dirs = null;
  if (providerSourceRoot) {
    dirs = resolveSessionDirs(providerSourceRoot, sessionId);
  }

  // Se o caller forneceu transcriptPath (ex.: payload do hook Stop), priorizar o irmão integral.
  const candidates = [];
  if (explicitTranscriptPath) {
    const dir = path.dirname(explicitTranscriptPath);
    const siblingFull = path.join(dir, 'transcript_full.jsonl');
    if (fs.existsSync(siblingFull)) {
      candidates.push({ kind: 'transcript_full', path: siblingFull, integral: true });
    }
    if (dirs && fs.existsSync(dirs.chunksFullDir)) {
      candidates.push({ kind: 'chunks_full', path: dirs.chunksFullDir, integral: true });
    }
    candidates.push({
      kind: path.basename(explicitTranscriptPath) === 'transcript_full.jsonl' ? 'transcript_full' : 'transcript_truncated',
      path: explicitTranscriptPath,
      integral: path.basename(explicitTranscriptPath) === 'transcript_full.jsonl',
    });
  } else if (dirs) {
    if (fs.existsSync(dirs.transcriptFullPath)) {
      candidates.push({ kind: 'transcript_full', path: dirs.transcriptFullPath, integral: true });
    }
    if (fs.existsSync(dirs.chunksFullDir)) {
      candidates.push({ kind: 'chunks_full', path: dirs.chunksFullDir, integral: true });
    }
    if (fs.existsSync(dirs.transcriptPath)) {
      candidates.push({ kind: 'transcript_truncated', path: dirs.transcriptPath, integral: false });
    }
    if (fs.existsSync(dirs.chunksTruncDir)) {
      candidates.push({ kind: 'chunks_truncated', path: dirs.chunksTruncDir, integral: false });
    }
  }

  let selected = null;
  for (const cand of candidates) {
    if (selected) {
      omittedSources.push({
        kind: cand.kind,
        path: cand.path,
        reason: `EQUIVALENT_OR_LOWER_PRIORITY_THAN:${selected.kind}`,
      });
      continue;
    }

    if (cand.kind === 'chunks_full' || cand.kind === 'chunks_truncated') {
      const chunkRes = reconstructChunksBuffer(cand.path, maxBytes);
      if (!chunkRes) {
        omittedSources.push({ kind: cand.kind, path: cand.path, reason: 'EMPTY_CHUNKS_DIR' });
        continue;
      }
      selected = {
        kind: cand.kind,
        integral: cand.integral && chunkRes.limitations.length === 0,
        buffer: chunkRes.buffer,
        sha256: chunkRes.sha256,
        totalFileBytes: chunkRes.totalFileBytes,
        primaryPath: cand.path,
        stable: true,
      };
      limitations.push(...chunkRes.limitations);
      if (!cand.integral) limitations.push('TRUNCATED_SOURCE_FALLBACK');
      usedSources.push({
        kind: cand.kind,
        path: cand.path,
        sha256: chunkRes.sha256,
        bytes: chunkRes.buffer.byteLength,
        chunksCount: chunkRes.usedFiles.length,
      });
    } else if (fs.existsSync(cand.path)) {
      const fileRes = readStableFileBuffer(cand.path, maxBytes);
      if (!fileRes.stable) limitations.push(`CONCURRENT_WRITE_INSTABILITY:${cand.path}`);
      if (fileRes.truncatedByLimit) limitations.push(`BYTE_LIMIT_EXCEEDED:${maxBytes}`);
      if (!cand.integral) limitations.push('TRUNCATED_SOURCE_FALLBACK');
      selected = {
        kind: cand.kind,
        integral: cand.integral && !fileRes.truncatedByLimit && fileRes.stable,
        buffer: fileRes.buffer,
        sha256: fileRes.sha256,
        totalFileBytes: fileRes.totalFileBytes,
        primaryPath: cand.path,
        stable: fileRes.stable,
      };
      usedSources.push({
        kind: cand.kind,
        path: cand.path,
        sha256: fileRes.sha256,
        bytes: fileRes.buffer.byteLength,
      });
    }
  }

  if (!selected) {
    throw new Error(`NO_READABLE_TRANSCRIPT_SOURCE:${sessionId}`);
  }

  return {
    provider: 'antigravity',
    sessionId,
    kind: selected.kind,
    integral: selected.integral,
    primaryPath: selected.primaryPath,
    buffer: selected.buffer,
    sourceStats: {
      bytesRead: selected.buffer.byteLength,
      totalFileBytes: selected.totalFileBytes,
      sourceSha256: selected.sha256,
      stable: selected.stable,
    },
    usedSources,
    omittedSources,
    limitations: [...new Set(limitations)],
  };
}

/**
 * Recupera saída complementar associada a um step (`steps/<N>/output.txt`)
 * com confinamento estrito dentro de `brain/<sessionId>/.system_generated/steps/`.
 *
 * @param {{
 *   providerSourceRoot: string,
 *   sessionId: string,
 *   stepNumber: number,
 *   maxBytes?: number
 * }} params
 */
export function readComplementaryStepOutput({
  providerSourceRoot,
  sessionId,
  stepNumber,
  maxBytes = DEFAULT_MAX_COMPLEMENTARY_BYTES,
}) {
  if (!Number.isInteger(stepNumber) || stepNumber < 0) {
    return { ok: false, reason: 'INVALID_STEP_NUMBER', content: null };
  }
  const dirs = resolveSessionDirs(providerSourceRoot, sessionId);
  const realStepsDir = safeRealpath(dirs.stepsDir).real;
  if (!realStepsDir) {
    return { ok: false, reason: 'STEPS_DIR_MISSING', content: null };
  }
  const candidate = path.join(realStepsDir, String(stepNumber), 'output.txt');
  const realCandidate = safeRealpath(candidate).real;
  if (!realCandidate || !isInsideDir(realCandidate, realStepsDir)) {
    return { ok: false, reason: 'COMPLEMENTARY_PATH_OUTSIDE_STEPS_DIR', content: null };
  }
  let stat;
  try {
    stat = fs.statSync(realCandidate);
  } catch {
    return { ok: false, reason: 'COMPLEMENTARY_FILE_UNREACHABLE', content: null };
  }
  if (!stat.isFile()) {
    return { ok: false, reason: 'COMPLEMENTARY_NOT_REGULAR_FILE', content: null };
  }
  let buf = fs.readFileSync(realCandidate);
  const truncated = buf.byteLength > maxBytes;
  if (truncated) buf = buf.subarray(0, maxBytes);
  return {
    ok: true,
    path: realCandidate,
    sha256: crypto.createHash('sha256').update(buf).digest('hex'),
    truncated,
    content: buf.toString('utf8'),
  };
}
