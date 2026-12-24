/**
 * @fileoverview Resolução portável do executável `sbx` e diagnóstico de contexto de usuário.
 *
 * Precedência de resolução:
 * 1. Configuração explícita (`sbxBin`)
 * 2. Variável de ambiente (`env.SBX_BIN` ou `env.DEV_BASE_SBX_BIN`)
 * 3. Configuração privada opcional (`privateConfig.sbxBin`)
 * 4. Busca no `PATH`
 * 5. Locais convencionais e portáveis relativos ao `homeDir` do usuário atual
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

function defaultExists(p) {
  try {
    return fs.existsSync(p);
  } catch {
    return false;
  }
}

function defaultStat(p) {
  try {
    return fs.statSync(p);
  } catch {
    return null;
  }
}

function defaultIsExecutable(p) {
  try {
    fs.accessSync(p, fs.constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

/**
 * Resolve o caminho do executável `sbx` e identifica incompatibilidades de contexto (ex.: `root` vs usuário).
 *
 * @param {{
 *   sbxBin?: string|null,
 *   env?: Record<string, string|undefined>,
 *   privateConfig?: { sbxBin?: string|null }|null,
 *   pathEnv?: string,
 *   homeDir?: string,
 *   uid?: number|null,
 *   platform?: string,
 *   existsSync?: (p: string) => boolean,
 *   statSync?: (p: string) => { uid?: number, isFile?: () => boolean }|null,
 *   isExecutable?: (p: string) => boolean
 * }} [options]
 */
export function resolveSbxExecutable(options = {}) {
  const env = options.env || process.env;
  const platform = options.platform || os.platform();
  const homeDir = options.homeDir || env.HOME || os.homedir();
  const pathEnv = options.pathEnv ?? env.PATH ?? '';
  const uid = options.uid !== undefined ? options.uid : (typeof process.getuid === 'function' ? process.getuid() : null);
  const exists = options.existsSync || defaultExists;
  const statFn = options.statSync || defaultStat;
  const canExec = options.isExecutable || defaultIsExecutable;

  const checkedLocations = [];
  const tryCandidate = (candidate, source) => {
    if (!candidate || typeof candidate !== 'string') return null;
    const trimmed = candidate.trim();
    if (!trimmed) return null;
    const isBareName = !trimmed.includes('/') && !trimmed.includes('\\');
    if (isBareName) {
      for (const dir of pathEnv.split(path.delimiter).filter(Boolean)) {
        const full = path.join(dir, trimmed);
        checkedLocations.push({ path: full, source: `${source}:PATH` });
        if (exists(full) && canExec(full)) {
          return { path: full, source };
        }
      }
      return null;
    }
    const resolved = path.resolve(trimmed);
    checkedLocations.push({ path: resolved, source });
    if (exists(resolved) && canExec(resolved)) {
      return { path: resolved, source };
    }
    return null;
  };

  let found =
    tryCandidate(options.sbxBin, 'explicit') ||
    tryCandidate(env.SBX_BIN || env.DEV_BASE_SBX_BIN, 'env') ||
    tryCandidate(options.privateConfig?.sbxBin, 'privateConfig') ||
    tryCandidate(platform === 'win32' ? 'sbx.exe' : 'sbx', 'path');

  let outsidePath = false;
  if (!found && platform !== 'win32') {
    const conventional = [
      homeDir ? path.join(homeDir, '.local', 'bin', 'sbx') : null,
      homeDir ? path.join(homeDir, '.local', 'share', 'docker-sandboxes', 'docker-sbx', 'sbx') : null,
      '/usr/local/bin/sbx',
      '/usr/bin/sbx',
    ].filter(Boolean);

    for (const cand of conventional) {
      const hit = tryCandidate(cand, 'conventional');
      if (hit) {
        found = hit;
        outsidePath = true;
        break;
      }
    }
  }

  const isRoot = uid === 0;
  const sudoUser = env.SUDO_USER || null;

  if (!found) {
    return {
      ok: false,
      status: isRoot ? 'ROOT_CONTEXT_MISMATCH' : 'NOT_INSTALLED',
      executablePath: null,
      source: null,
      outsidePath: false,
      uid,
      isRoot,
      sudoUser,
      ownerUid: null,
      contextMismatch: isRoot,
      checkedLocations,
      recommendation: isRoot
        ? 'Executando como root sem sbx no PATH. Não reinstale o SBX como root; execute com o usuário convencional autenticado.'
        : 'Instale o Docker Sandboxes (sbx) ou informe o caminho via --sbx-bin / SBX_BIN.',
    };
  }

  const st = statFn(found.path);
  const ownerUid = typeof st?.uid === 'number' ? st.uid : null;
  const contextMismatch = Boolean(isRoot && ownerUid !== null && ownerUid !== 0);

  let status = outsidePath ? 'FOUND_OUTSIDE_PATH' : 'FOUND';
  if (contextMismatch || (isRoot && sudoUser)) {
    status = 'ROOT_CONTEXT_MISMATCH';
  }

  return {
    ok: !contextMismatch,
    status,
    executablePath: found.path,
    source: found.source,
    outsidePath,
    uid,
    isRoot,
    sudoUser,
    ownerUid,
    contextMismatch,
    checkedLocations,
    recommendation: contextMismatch
      ? 'O executável pertence a outro usuário e o comando está rodando como root. Execute com o mesmo usuário que autenticou o sbx.'
      : outsidePath
        ? 'SBX encontrado fora do PATH padrão; adicione o diretório ao PATH ou configure SBX_BIN.'
        : null,
  };
}
