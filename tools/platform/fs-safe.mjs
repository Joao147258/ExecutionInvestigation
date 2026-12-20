/**
 * @fileoverview Utilitários seguros de sistema de arquivos, confinamento de caminhos e XDG.
 *
 * Responsabilidades:
 * - Escrita atômica via arquivo temporário irmão + `renameSync` (e `fsyncSync` opcional).
 * - Resolução segura de realpath (`safeRealpath`) e confinamento de caminhos (`assertConfinedPath`).
 * - Validação de slugs e identificadores contra traversal (`validateSafeSlug`, `validateSafeId`).
 * - Resolução de diretórios conforme XDG Base Directory Specification (`resolveXdgDirs`).
 *
 * Nota sobre atomicidade vs durabilidade:
 * `renameSync` garante atomicidade de substituição no namespace POSIX (o leitor vê o arquivo
 * antigo completo ou o novo completo, nunca conteúdo parcial). Durabilidade após falha de energia
 * ou crash do kernel exige `durable: true` (que executa `fsyncSync` no arquivo temporário antes
 * do `renameSync`, além de `fsync` no diretório pai quando suportado).
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/**
 * Resolve `fs.realpathSync` sem lançar exceção, classificando `NOT_FOUND` vs erro.
 *
 * @param {string} targetPath
 * @returns {{ real: string|null, status: string }}
 */
export function safeRealpath(targetPath) {
  try {
    return { real: fs.realpathSync(targetPath), status: 'OK' };
  } catch (err) {
    return {
      real: null,
      status: err && typeof err === 'object' && 'code' in err ? String(err.code === 'ENOENT' ? 'NOT_FOUND' : err.code) : 'ERROR',
    };
  }
}

/**
 * Garante que `candidatePath` permaneça confinado dentro de `baseDir`,
 * bloqueando path traversal (`..`) e escapes por symlink (inclusive no pai existente).
 *
 * @param {string} baseDir Diretório raiz autorizado.
 * @param {string} candidatePath Caminho relativo ou absoluto a validar.
 * @returns {string} Caminho absoluto validado dentro de `baseDir`.
 */
export function assertConfinedPath(baseDir, candidatePath) {
  const baseCheck = safeRealpath(baseDir);
  const resolvedBase = baseCheck.real || path.resolve(baseDir);
  const resolvedCandidate = path.isAbsolute(candidatePath)
    ? path.resolve(candidatePath)
    : path.resolve(resolvedBase, candidatePath);

  const relFromBase = path.relative(resolvedBase, resolvedCandidate);
  if (relFromBase === '..' || relFromBase.startsWith(`..${path.sep}`) || path.isAbsolute(relFromBase)) {
    throw new Error(`PATH_TRAVERSAL_BLOCKED:${candidatePath}`);
  }

  // Se o alvo existe (ou é symlink quebrado), verifica lstat/realpath
  let exists = false;
  try {
    fs.lstatSync(resolvedCandidate);
    exists = true;
  } catch {
    exists = false;
  }

  if (exists) {
    const realCand = safeRealpath(resolvedCandidate);
    if (!realCand.real) {
      // Symlink quebrado: inspeciona readlink para garantir que não aponta para fora
      const st = fs.lstatSync(resolvedCandidate);
      if (st.isSymbolicLink()) {
        const linkTarget = fs.readlinkSync(resolvedCandidate);
        const targetAbs = path.resolve(path.dirname(resolvedCandidate), linkTarget);
        const relLink = path.relative(resolvedBase, targetAbs);
        if (relLink === '..' || relLink.startsWith(`..${path.sep}`) || path.isAbsolute(relLink)) {
          throw new Error(`SYMLINK_ESCAPE_BLOCKED:${candidatePath}`);
        }
      }
      return resolvedCandidate;
    }
    const relReal = path.relative(resolvedBase, realCand.real);
    if (relReal === '..' || relReal.startsWith(`..${path.sep}`) || path.isAbsolute(relReal)) {
      throw new Error(`SYMLINK_ESCAPE_BLOCKED:${candidatePath}`);
    }
    return realCand.real;
  }

  // Alvo ainda não existe: caminha até o ancestral existente mais próximo DENTRO de baseDir
  let probe = path.dirname(resolvedCandidate);
  while (probe && probe !== path.dirname(probe)) {
    const relProbe = path.relative(resolvedBase, probe);
    if (relProbe === '..' || relProbe.startsWith(`..${path.sep}`) || path.isAbsolute(relProbe)) {
      break;
    }
    const check = safeRealpath(probe);
    if (check.real) {
      const relAnc = path.relative(resolvedBase, check.real);
      if (relAnc === '..' || relAnc.startsWith(`..${path.sep}`) || path.isAbsolute(relAnc)) {
        throw new Error(`SYMLINK_ESCAPE_BLOCKED:${candidatePath}`);
      }
      break;
    }
    probe = path.dirname(probe);
  }

  return resolvedCandidate;
}

/**
 * Resolve o caminho canônico de um destino que pode ainda não existir,
 * resolvendo symlinks do ancestral existente mais próximo.
 *
 * @param {string} targetPath
 * @returns {string}
 */
function resolveCanonicalMaybeMissing(targetPath) {
  const abs = path.resolve(targetPath);
  const direct = safeRealpath(abs);
  if (direct.real) return direct.real;

  const missingParts = [];
  let probe = abs;
  while (probe && probe !== path.dirname(probe)) {
    const check = safeRealpath(probe);
    if (check.real) {
      return path.join(check.real, ...missingParts.reverse());
    }
    missingParts.push(path.basename(probe));
    probe = path.dirname(probe);
  }
  return abs;
}

/**
 * Garante que `outputDir` seja estritamente externo ao `workspacePath` investigado,
 * resolvendo caminhos relativos, destinos inexistentes e symlinks.
 *
 * @param {string} workspacePath Caminho do workspace investigado.
 * @param {string} outputDir Diretório de destino para escrita.
 * @returns {string} Caminho canônico validado de `outputDir`.
 * @throws {Error} Lança `OUTPUT_DIR_INSIDE_WORKSPACE` se `outputDir` estiver dentro do workspace.
 */
export function assertExternalOutputDir(workspacePath, outputDir) {
  const canonicalWs = resolveCanonicalMaybeMissing(workspacePath);
  const canonicalOut = resolveCanonicalMaybeMissing(outputDir);
  const rel = path.relative(canonicalWs, canonicalOut);
  if (rel === '' || (rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel))) {
    throw new Error(`OUTPUT_DIR_INSIDE_WORKSPACE:${outputDir}`);
  }
  return canonicalOut;
}

/**
 * Grava um arquivo de forma atômica via arquivo temporário irmão + `renameSync`.
 *
 * @param {string} filePath Caminho de destino.
 * @param {string|Buffer} data Conteúdo a gravar.
 * @param {{ mode?: number, dirMode?: number, durable?: boolean }} [options]
 */
export function writeFileAtomic(filePath, data, options = {}) {
  const mode = options.mode ?? 0o600;
  const dirMode = options.dirMode ?? 0o700;
  const durable = Boolean(options.durable);

  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true, mode: dirMode });

  const tmpPath = path.join(dir, `.${path.basename(filePath)}.${process.pid}.${crypto.randomUUID()}.tmp`);
  let fd = null;
  try {
    fd = fs.openSync(tmpPath, 'w', mode);
    if (Buffer.isBuffer(data)) {
      fs.writeSync(fd, data, 0, data.length, null);
    } else {
      fs.writeSync(fd, String(data), null, 'utf8');
    }
    if (durable) {
      fs.fsyncSync(fd);
    }
    fs.closeSync(fd);
    fd = null;
    try {
      fs.chmodSync(tmpPath, mode);
    } catch {
      // Ignora em filesystems sem suporte POSIX completo.
    }
    fs.renameSync(tmpPath, filePath);
  } catch (err) {
    if (fd !== null) {
      try {
        fs.closeSync(fd);
      } catch {
        // Ignore
      }
    }
    try {
      fs.rmSync(tmpPath, { force: true });
    } catch {
      // Ignore
    }
    throw err;
  }
}

/**
 * Sanitiza um slug de diretório/arquivo rejeitando `.`, `..` e caracteres inseguros.
 *
 * @param {string} raw
 * @param {string} [fallback='general']
 * @returns {string}
 */
export function validateSafeSlug(raw, fallback = 'general') {
  const cleaned = String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^\.+|\.+$/g, '')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);

  if (!cleaned || cleaned === '.' || cleaned === '..' || cleaned.includes('..')) {
    return fallback;
  }
  return cleaned;
}

/**
 * Valida identificadores como `backupId` para evitar path traversal (`/`, `\`, `..`, NUL).
 *
 * @param {string} raw
 * @returns {string}
 */
export function validateSafeId(raw) {
  const str = String(raw || '');
  if (!str || str === '.' || str === '..' || str.includes('..') || str.includes('/') || str.includes('\\') || str.includes('\0')) {
    throw new Error(`INVALID_IDENTIFIER:${str}`);
  }
  if (!/^[a-zA-Z0-9._-]+$/.test(str)) {
    throw new Error(`INVALID_IDENTIFIER:${str}`);
  }
  return str;
}

/**
 * Resolve diretórios base conforme a XDG Base Directory Specification.
 *
 * @param {NodeJS.ProcessEnv} [env=process.env]
 * @param {string} [homeDir=os.homedir()]
 * @returns {{ configHome: string, stateHome: string, dataHome: string, cacheHome: string }}
 */
export function resolveXdgDirs(env = process.env, homeDir = os.homedir()) {
  const pick = (envKey, fallbackRel) => {
    const val = env[envKey];
    if (typeof val === 'string' && path.isAbsolute(val)) return val;
    return path.join(homeDir, fallbackRel);
  };
  return {
    configHome: pick('XDG_CONFIG_HOME', '.config'),
    stateHome: pick('XDG_STATE_HOME', path.join('.local', 'state')),
    dataHome: pick('XDG_DATA_HOME', path.join('.local', 'share')),
    cacheHome: pick('XDG_CACHE_HOME', '.cache'),
  };
}
