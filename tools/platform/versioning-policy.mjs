/**
 * @fileoverview Verificador determinístico da política de versionamento e privacidade (`versioning-policy.mjs`).
 *
 * Utiliza comandos oficiais do Git com saída delimitada por NUL (`-z`) e isola
 * `core.excludesFile=/dev/null` para impedir que exclusões globais do usuário
 * mascarem ou distorçam a análise do repositório.
 *
 * Nunca retorna `PASS` quando `.git` existe mas o Git falha na execução (`BLOCKED`).
 */

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { safeRealpath } from './fs-safe.mjs';

const PRIVATE_PATH_PATTERNS = [
  { id: 'PRIVATE_LOCAL_DIR', re: /(?:^|\/)\.local(?:\/|$)/ },
  { id: 'EXECUTION_HISTORY_DATA', re: /(?:^|\/)records\/execution-history(?:\/|$)/ },
  { id: 'ENV_FILE', re: /(?:^|\/)\.env$/ },
  { id: 'ENV_VARIANT_FILE', re: /(?:^|\/)\.env\.(?!example$)[^/]+$/ },
  { id: 'KEY_OR_CERT_FILE', re: /\.(?:pem|key|p12|pfx)$/i },
  { id: 'LOCAL_SANDBOX_FILE', re: /(?:^|\/)sandbox\/local\.sbxenv\.yaml$/ },
  { id: 'LOCAL_SANDBOX_OUTPUT', re: /(?:^|\/)sandbox\/output(?:\/|$)/ },
  { id: 'LAB_SANDBOX_RUNTIME', re: /(?:^|\/)lab\/docker-sandbox\/(?:output|sources)(?:\/|$)/ },
];

const OVERLY_BROAD_RULES = new Set([
  '*',
  '**',
  '*.md',
  '*.json',
  '*.mjs',
  '*.js',
  '*.ts',
  '.agents',
  '.agents/',
  'docs',
  'docs/',
  'tools',
  'tools/',
  'bin',
  'bin/',
  'scripts',
  'scripts/',
]);

/**
 * Classifica se um caminho relativo pertence a uma categoria privada.
 *
 * @param {string} relPath
 * @returns {string|null}
 */
export function matchPrivatePathRule(relPath) {
  const norm = String(relPath || '').replace(/\\/g, '/').replace(/^\.\//, '');
  for (const pat of PRIVATE_PATH_PATTERNS) {
    if (pat.re.test(norm)) return pat.id;
  }
  return null;
}

function splitNul(bufOrStr) {
  if (!bufOrStr) return [];
  return String(bufOrStr).split('\0').filter(Boolean);
}

function runGitNul(cwd, args) {
  return spawnSync('git', ['-c', 'core.excludesFile=/dev/null', ...args], {
    cwd,
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
  });
}

function checkBroadGitignoreRules(root) {
  const giPath = path.join(root, '.gitignore');
  const findings = [];
  if (!fs.existsSync(giPath)) {
    findings.push({ file: '.gitignore', rule: 'MISSING_GITIGNORE' });
    return findings;
  }
  const lines = fs.readFileSync(giPath, 'utf8').split(/\r?\n/);
  for (let i = 0; i < lines.length; i += 1) {
    const trimmed = lines[i].trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    if (OVERLY_BROAD_RULES.has(trimmed)) {
      findings.push({ file: '.gitignore', line: i + 1, rule: 'OVERLY_BROAD_GITIGNORE_RULE', pattern: trimmed });
    }
  }
  return findings;
}

function checkIgnoreProbes(root) {
  const errors = [];
  const mustIgnore = ['.local/probe.tmp', 'records/execution-history/probe.md', '.env'];
  const mustNotIgnore = ['.env.example', 'README.md', 'AGENTS.md'];
  const allProbes = [...mustIgnore, ...mustNotIgnore];

  const res = spawnSync(
    'git',
    ['-c', 'core.excludesFile=/dev/null', 'check-ignore', '-v', '--no-index', '--stdin', '-z'],
    { cwd: root, input: `${allProbes.join('\0')}\0`, encoding: 'utf8' },
  );

  // exit code 0 = at least one matched, 1 = none matched, 128 = error
  if (res.error || (res.status !== 0 && res.status !== 1)) {
    return { ok: false, blocked: true, errors: [{ rule: 'GIT_CHECK_IGNORE_FAILED', message: (res.stderr || '').trim() }] };
  }

  // Output format with -v -z: <source>\0<linenum>\0<pattern>\0<pathname>\0
  // Note: git check-ignore -v also outputs negated patterns starting with '!' (which mean NOT ignored).
  const parts = String(res.stdout || '').split('\0');
  const ignoredMap = new Map();
  for (let i = 0; i + 3 < parts.length; i += 4) {
    const source = parts[i];
    const lineNum = parts[i + 1];
    const pattern = parts[i + 2];
    const pathname = parts[i + 3];
    if (pathname) {
      if (pattern.startsWith('!')) {
        ignoredMap.delete(pathname);
      } else {
        ignoredMap.set(pathname, { source, lineNum, pattern });
      }
    }
  }

  for (const p of mustIgnore) {
    if (!ignoredMap.has(p)) {
      errors.push({ file: p, rule: 'PRIVATE_PATH_NOT_IGNORED' });
    }
  }
  for (const p of mustNotIgnore) {
    if (ignoredMap.has(p)) {
      const info = ignoredMap.get(p);
      errors.push({ file: p, rule: 'PUBLIC_FILE_IGNORED', source: info.source, pattern: info.pattern });
    }
  }

  return { ok: true, blocked: false, errors };
}

function checkDistCleanliness(root) {
  const distRoot = path.join(root, 'dist', 'starter-kit');
  const errors = [];
  if (!fs.existsSync(distRoot)) return errors;

  const walk = (dir) => {
    for (const name of fs.readdirSync(dir).sort()) {
      const full = path.join(dir, name);
      const st = fs.lstatSync(full);
      const rel = path.relative(distRoot, full).split(path.sep).join('/');
      const priv = matchPrivatePathRule(rel);
      if (priv) {
        errors.push({ file: `dist/starter-kit/${rel}`, rule: 'PRIVATE_FILE_IN_DIST', category: priv });
      }
      if (st.isDirectory()) walk(full);
    }
  };
  walk(distRoot);
  return errors;
}

/**
 * QG-VER: Verifica conformidade com a política de versionamento, exclusões e privacidade.
 *
 * @param {{ target: string, checkHistory?: boolean, checkDist?: boolean }} options
 */
export function checkVersioningPolicy({ target, checkHistory = false, checkDist = false }) {
  const realCheck = safeRealpath(target);
  if (!realCheck.real) {
    return { status: 'BLOCKED', ok: false, target, errors: [{ rule: 'TARGET_NOT_FOUND' }] };
  }
  const root = realCheck.real;

  const errors = [];
  const warnings = [];

  errors.push(...checkBroadGitignoreRules(root));

  if (checkDist) {
    errors.push(...checkDistCleanliness(root));
  }

  const hasGitMarker = fs.existsSync(path.join(root, '.git'));
  if (!hasGitMarker) {
    return {
      status: errors.length === 0 ? 'PASS' : 'FAIL',
      ok: errors.length === 0,
      target: root,
      isGit: false,
      errors,
      warnings,
    };
  }

  // 1. Confirma repositório Git válido
  const insideRes = runGitNul(root, ['rev-parse', '--is-inside-work-tree']);
  if (insideRes.error || insideRes.status !== 0 || insideRes.stdout.trim() !== 'true') {
    return {
      status: 'BLOCKED',
      ok: false,
      target: root,
      isGit: true,
      errors: [{ rule: 'GIT_EXECUTION_FAILED', message: (insideRes.stderr || 'rev-parse failed').trim() }],
      warnings,
    };
  }

  // 2. Arquivos rastreados (NUL-delimited)
  const lsRes = runGitNul(root, ['ls-files', '-z']);
  if (lsRes.status !== 0) {
    return {
      status: 'BLOCKED',
      ok: false,
      target: root,
      isGit: true,
      errors: [{ rule: 'GIT_LS_FILES_FAILED', message: (lsRes.stderr || '').trim() }],
      warnings,
    };
  }
  const trackedFiles = splitNul(lsRes.stdout);
  for (const rel of trackedFiles) {
    const priv = matchPrivatePathRule(rel);
    if (priv) {
      errors.push({ file: rel, rule: 'PRIVATE_FILE_TRACKED', category: priv });
    }
  }

  // 3. Arquivos em stage (inclui adicionados à força antes do commit)
  const stagedRes = runGitNul(root, ['diff', '--cached', '--name-only', '--diff-filter=ACMR', '-z']);
  if (stagedRes.status !== 0) {
    return {
      status: 'BLOCKED',
      ok: false,
      target: root,
      isGit: true,
      errors: [{ rule: 'GIT_DIFF_CACHED_FAILED', message: (stagedRes.stderr || '').trim() }],
      warnings,
    };
  }
  for (const rel of splitNul(stagedRes.stdout)) {
    const priv = matchPrivatePathRule(rel);
    if (priv) {
      errors.push({ file: rel, rule: 'PRIVATE_FILE_STAGED', category: priv });
    }
  }

  // 4. Arquivos rastreados que também casam com regras de exclusão (git add -f ou legado rastreado)
  const ignoredTrackedRes = runGitNul(root, ['ls-files', '--cached', '--ignored', '--exclude-standard', '-z']);
  if (ignoredTrackedRes.status === 0) {
    for (const rel of splitNul(ignoredTrackedRes.stdout)) {
      errors.push({ file: rel, rule: 'IGNORED_FILE_TRACKED' });
    }
  }

  // 5. Symlinks rastreados apontando para fora do repositório
  const stageModeRes = runGitNul(root, ['ls-files', '-s', '-z']);
  if (stageModeRes.status === 0) {
    for (const entry of splitNul(stageModeRes.stdout)) {
      // format: <mode> <hash> <stage>\t<path>
      const tabIdx = entry.indexOf('\t');
      if (tabIdx === -1) continue;
      const meta = entry.slice(0, tabIdx);
      const rel = entry.slice(tabIdx + 1);
      if (meta.startsWith('120000 ')) {
        const abs = path.join(root, rel);
        try {
          const linkTarget = fs.readlinkSync(abs);
          const resolvedTarget = path.resolve(path.dirname(abs), linkTarget);
          const relOut = path.relative(root, resolvedTarget);
          if (relOut === '..' || relOut.startsWith(`..${path.sep}`) || path.isAbsolute(relOut)) {
            errors.push({ file: rel, rule: 'SYMLINK_OUTSIDE_REPO', target: linkTarget });
          }
        } catch {
          // ignore if deleted in working tree
        }
      }
    }
  }

  // 6. Probes de git check-ignore (garante proteção de .local/, records/, .env e preservação de .env.example)
  const probeRes = checkIgnoreProbes(root);
  if (probeRes.blocked) {
    return {
      status: 'BLOCKED',
      ok: false,
      target: root,
      isGit: true,
      errors: probeRes.errors,
      warnings,
    };
  }
  errors.push(...probeRes.errors);

  // 7. Auditoria de histórico de commits (quando checkHistory: true e HEAD existe)
  if (checkHistory) {
    const hasHead = runGitNul(root, ['rev-parse', '--verify', 'HEAD']);
    if (hasHead.status === 0) {
      const histRes = runGitNul(root, ['log', '--all', '--format=', '--name-only', '-z']);
      if (histRes.status !== 0) {
        return {
          status: 'BLOCKED',
          ok: false,
          target: root,
          isGit: true,
          errors: [{ rule: 'GIT_LOG_FAILED', message: (histRes.stderr || '').trim() }],
          warnings,
        };
      }
      const seenHistoryPrivate = new Set();
      for (const rel of splitNul(histRes.stdout)) {
        const priv = matchPrivatePathRule(rel);
        if (priv && !seenHistoryPrivate.has(rel)) {
          seenHistoryPrivate.add(rel);
          errors.push({ file: rel, rule: 'PRIVATE_FILE_IN_HISTORY', category: priv });
        }
      }
    }
  }

  return {
    status: errors.length === 0 ? 'PASS' : 'FAIL',
    ok: errors.length === 0,
    target: root,
    isGit: true,
    trackedFilesCount: trackedFiles.length,
    checkedHistory: Boolean(checkHistory),
    checkedDist: Boolean(checkDist),
    errors,
    warnings,
  };
}
