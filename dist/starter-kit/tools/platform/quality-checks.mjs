/**
 * @fileoverview Funções determinísticas dos Quality Gates (`quality-checks.mjs`).
 *
 * Implementa verificações reutilizáveis sem dependências npm externas:
 * - Portabilidade (`checkPortability`)
 * - Código e sintaxe (`checkCode`)
 * - Segurança estática (`checkSecurity`)
 * - Documentação e links (`checkDocs`)
 * - Containers e sandboxes (`checkContainers`)
 * - Harness: agentes, skills e hooks (`checkHarness`)
 * - Preparação para publicação (`checkPublication`)
 */

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const PERSONAL_PATH_RE = /(?:\/home\/[a-zA-Z0-9._-]+\/|\/Users\/[a-zA-Z0-9._-]+\/|C:\\Users\\[a-zA-Z0-9._-]+\\)/g;
const HARNESS_LEAK_PATTERNS = [
  { id: 'HARNESS_SOURCE_REPO', re: /DeveloperLabTools\/ExecutionHistory/ },
  { id: 'HARNESS_PERSONAL_EXPORT', re: /JoaoVitorDantas_2026-12-17_e770f817\.md/ },
  { id: 'HARNESS_HOMOLOGATION_DOC', re: /docs\/HOMOLOGATION\.md/ },
];

const SECRET_PATTERNS = [
  { id: 'GITHUB_TOKEN', re: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b/ },
  { id: 'GITHUB_FINE_GRAINED_PAT', re: /\bgithub_pat_[A-Za-z0-9_]{20,}\b/ },
  { id: 'NPM_TOKEN', re: /\bnpm_[A-Za-z0-9]{20,}\b/ },
  { id: 'OPENAI_LIKE_KEY', re: /\bsk-[A-Za-z0-9]{20,}\b/ },
  { id: 'AWS_ACCESS_KEY', re: /\bAKIA[0-9A-Z]{16}\b/ },
  { id: 'PRIVATE_KEY_HEADER', re: /-----BEGIN (?:RSA |EC |OPENSSH |PGP )?PRIVATE KEY-----/ },
  { id: 'BEARER_TOKEN_LITERAL', re: /Bearer\s+[A-Za-z0-9._-]{20,}/ },
];

const IGNORE_DIRS = new Set(['.git', 'node_modules', 'output', 'sources', 'records', 'coverage', '.local']);

function walkFiles(dir, exts, baseDir = dir, skipTests = false) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const name of fs.readdirSync(dir).sort()) {
    if (IGNORE_DIRS.has(name)) continue;
    const full = path.join(dir, name);
    let st;
    try {
      st = fs.lstatSync(full);
    } catch {
      continue;
    }
    if (st.isDirectory()) {
      out.push(...walkFiles(full, exts, baseDir, skipTests));
    } else if (st.isFile()) {
      const ext = path.extname(name);
      const isSpecial = name === '.dockerignore' || name.startsWith('Dockerfile');
      if (!exts ? true : exts.has(ext) || (exts === null && isSpecial)) {
        const rel = path.relative(baseDir, full).split(path.sep).join('/');
        if (skipTests && rel.startsWith('tests/')) continue;
        out.push({ full, rel });
      }
    }
  }
  return out;
}

function probeBinary(cmd, args = ['--version']) {
  const res = spawnSync(cmd, args, { encoding: 'utf8', timeout: 3000 });
  if (res.error) return { present: false, version: null };
  return { present: res.status === 0, version: (res.stdout || '').trim().split(/\r?\n/)[0] || null };
}

/**
 * QG-PORT: Verifica portabilidade (ausência de caminhos pessoais e vazamentos de harness).
 *
 * @param {{ target: string }} options
 */
export function checkPortability({ target }) {
  const root = path.resolve(target);
  if (!fs.existsSync(root)) {
    return { status: 'BLOCKED', ok: false, target: root, findings: ['TARGET_NOT_FOUND'] };
  }

  const exts = new Set(['.mjs', '.js', '.ts', '.mts', '.json', '.md', '.yaml', '.yml', '.sh', '.dockerignore']);
  const files = walkFiles(root, exts, root, true).filter(
    (f) => f.rel !== 'scripts/verify-portability.mjs' && f.rel !== 'tools/platform/quality-checks.mjs',
  );

  const findings = [];
  for (const f of files) {
    const content = fs.readFileSync(f.full, 'utf8');
    const lines = content.split(/\r?\n/);
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i];
      PERSONAL_PATH_RE.lastIndex = 0;
      const pMatch = line.match(PERSONAL_PATH_RE);
      if (pMatch && !line.includes('<user>')) {
        findings.push({ file: f.rel, line: i + 1, type: 'PERSONAL_PATH', match: pMatch[0] });
      }
      if (f.rel !== 'scripts/verify-template.mjs') {
        for (const pat of HARNESS_LEAK_PATTERNS) {
          if (pat.re.test(line)) {
            findings.push({ file: f.rel, line: i + 1, type: pat.id });
          }
        }
      }
    }
  }

  return {
    status: findings.length === 0 ? 'PASS' : 'FAIL',
    ok: findings.length === 0,
    target: root,
    scannedFiles: files.length,
    findings,
  };
}

/**
 * QG-CODE: Verifica sintaxe JS (`node --check`), scripts shell (`shellcheck`) e TypeScript (`tsc --noEmit` se disponível).
 *
 * @param {{ target: string }} options
 */
export function checkCode({ target }) {
  const root = path.resolve(target);
  if (!fs.existsSync(root)) {
    return { status: 'BLOCKED', ok: false, target: root, errors: ['TARGET_NOT_FOUND'] };
  }

  const mjsFiles = walkFiles(root, new Set(['.mjs']), root, false)
    .filter((f) => !f.rel.startsWith('dist/'));
  const jsFiles = walkFiles(root, new Set(['.js']), root, false)
    .filter((f) => !f.rel.startsWith('dist/'));
  const errors = [];

  for (const f of [...mjsFiles, ...jsFiles]) {
    const res = spawnSync(process.execPath, ['--check', f.full], { encoding: 'utf8' });
    if (res.status !== 0) {
      errors.push({ file: f.rel, rule: 'SYNTAX_ERROR', message: (res.stderr || '').trim() });
    }
  }

  const shFiles = walkFiles(root, new Set(['.sh']), root, false)
    .filter((f) => !f.rel.startsWith('dist/'));
  const shellcheckBin = probeBinary('shellcheck', ['--version']);
  let shellcheckStatus = 'NOT_APPLICABLE';
  if (shFiles.length > 0) {
    if (!shellcheckBin.present) {
      shellcheckStatus = 'NOT_RUN';
    } else {
      let shOk = true;
      for (const f of shFiles) {
        const res = spawnSync('shellcheck', [f.full], { encoding: 'utf8' });
        if (res.status !== 0) {
          shOk = false;
          errors.push({ file: f.rel, rule: 'SHELLCHECK_ERROR', message: (res.stdout || res.stderr || '').trim() });
        }
      }
      shellcheckStatus = shOk ? 'PASS' : 'FAIL';
    }
  }

  let tscStatus = 'NOT_APPLICABLE';
  if (fs.existsSync(path.join(root, 'tsconfig.json'))) {
    const tscBin = probeBinary('tsc', ['--version']);
    if (!tscBin.present) {
      tscStatus = 'NOT_RUN';
    } else {
      const res = spawnSync('tsc', ['--noEmit'], { cwd: root, encoding: 'utf8' });
      tscStatus = res.status === 0 ? 'PASS' : 'FAIL';
      if (res.status !== 0) {
        errors.push({ file: 'tsconfig.json', rule: 'TSC_TYPECHECK_ERROR', message: (res.stdout || res.stderr || '').trim() });
      }
    }
  }

  return {
    status: errors.length === 0 ? 'PASS' : 'FAIL',
    ok: errors.length === 0,
    target: root,
    checkedMjsFiles: mjsFiles.length,
    checkedJsFiles: jsFiles.length,
    checkedShFiles: shFiles.length,
    technologyCoverage: {
      mjs: 'PASS',
      js: 'PASS',
      sh: shellcheckStatus,
      ts: tscStatus,
    },
    optionalTools: {
      shellcheck: { status: shellcheckStatus },
      tsc: { status: tscStatus },
    },
    errors,
  };
}

/**
 * QG-SEC: Scanner estático de segredos, interpolação de shell insegura e `.env` rastreados.
 *
 * @param {{ target: string }} options
 */
export function checkSecurity({ target }) {
  const root = path.resolve(target);
  if (!fs.existsSync(root)) {
    return { status: 'BLOCKED', ok: false, target: root, findings: ['TARGET_NOT_FOUND'] };
  }

  const skipSelf = new Set([
    'tools/platform/quality-checks.mjs',
    'tools/machine/gemini-hygiene.mjs',
    'tools/execution-history/processing/sanitizer.mjs',
  ]);
  const files = walkFiles(root, null, root, true).filter(
    (f) => !skipSelf.has(f.rel) && !f.rel.startsWith('dist/'),
  );

  const hasGit = fs.existsSync(path.join(root, '.git'));
  let localIgnoredEnvFiles = 0;

  const findings = [];
  for (const f of files) {
    const base = path.basename(f.rel);
    if (base === '.env' || (base.startsWith('.env.') && !f.rel.endsWith('.example'))) {
      if (hasGit) {
        const isTracked = spawnSync('git', ['ls-files', '--error-unmatch', f.rel], { cwd: root, encoding: 'utf8' }).status === 0;
        const isIgnored = spawnSync('git', ['-c', 'core.excludesFile=/dev/null', 'check-ignore', '-q', f.rel], { cwd: root, encoding: 'utf8' }).status === 0;
        if (!isTracked && isIgnored) {
          localIgnoredEnvFiles += 1;
          continue;
        }
        findings.push({ file: f.rel, line: 1, rule: 'ENV_FILE_EXPOSED' });
      } else {
        findings.push({ file: f.rel, line: 1, rule: 'ENV_FILE_PRESENT' });
      }
      continue;
    }
    const ext = path.extname(f.rel);
    if (!['.mjs', '.js', '.ts', '.mts', '.json', '.md', '.yaml', '.yml', '.sh'].includes(ext)) continue;

    const content = fs.readFileSync(f.full, 'utf8');
    const lines = content.split(/\r?\n/);
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i];
      for (const pat of SECRET_PATTERNS) {
        if (pat.re.test(line)) {
          findings.push({ file: f.rel, line: i + 1, rule: pat.id });
        }
      }
      if (['.mjs', '.js'].includes(ext) && /\b(?:exec|execSync)\s*\(\s*`[^`]*\$\{/.test(line)) {
        findings.push({ file: f.rel, line: i + 1, rule: 'UNSAFE_SHELL_INTERPOLATION' });
      }
    }
  }

  const gitleaksBin = probeBinary('gitleaks', ['version']);
  let gitleaksStatus = 'NOT_RUN';
  if (gitleaksBin.present) {
    const res = spawnSync('gitleaks', ['detect', '--source', root, '--no-git', '--no-banner', '--redact'], { encoding: 'utf8' });
    gitleaksStatus = res.status === 0 ? 'PASS' : 'FAIL';
    if (res.status !== 0) {
      findings.push({ file: '.', line: 1, rule: 'GITLEAKS_DETECTED_SECRET' });
    }
  }

  return {
    status: findings.length === 0 ? 'PASS' : 'FAIL',
    ok: findings.length === 0,
    target: root,
    scannedFiles: files.length,
    localIgnoredEnvFiles,
    optionalTools: {
      gitleaks: { status: gitleaksStatus },
    },
    findings,
  };
}

function slugifyMarkdownHeading(heading) {
  const base = heading
    .trim()
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[`*_~()[\]{}.,:;!?/\\'"@#$%^&+=<>|]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '');
  return base;
}

function extractMarkdownHeadingSlugs(content) {
  const withoutFences = content.replace(/```[\s\S]*?```/g, '');
  const slugs = new Set();
  const counts = new Map();
  for (const line of withoutFences.split(/\r?\n/)) {
    const m = line.match(/^#{1,6}\s+(.+?)\s*#*\s*$/);
    if (!m) continue;
    const rawSlug = slugifyMarkdownHeading(m[1]);
    if (!rawSlug) continue;
    const prevCount = counts.get(rawSlug) || 0;
    counts.set(rawSlug, prevCount + 1);
    slugs.add(prevCount === 0 ? rawSlug : `${rawSlug}-${prevCount}`);
  }
  return slugs;
}

/**
 * QG-DOCS: Verifica existência de documentação mínima, links internos, âncoras,
 * nomenclatura canônica e correspondência entre manifestos/gates e documentação.
 *
 * @param {{ target: string }} options
 */
export function checkDocs({ target }) {
  const root = path.resolve(target);
  if (!fs.existsSync(root)) {
    return { status: 'BLOCKED', ok: false, target: root, errors: ['TARGET_NOT_FOUND'] };
  }

  const errors = [];
  for (const reqDoc of ['README.md', 'AGENTS.md']) {
    const p = path.join(root, reqDoc);
    if (!fs.existsSync(p) || fs.readFileSync(p, 'utf8').trim().length === 0) {
      errors.push({ file: reqDoc, rule: 'MISSING_OR_EMPTY_DOC' });
    }
  }

  const mdFiles = walkFiles(root, new Set(['.md']), root, true)
    .filter((f) => !f.rel.startsWith('dist/'));
  const linkRe = /\[[^\]]*\]\(([^)]+)\)/g;
  const headingCache = new Map();
  const getSlugs = (absPath) => {
    if (!headingCache.has(absPath)) {
      headingCache.set(absPath, extractMarkdownHeadingSlugs(fs.readFileSync(absPath, 'utf8')));
    }
    return headingCache.get(absPath);
  };

  for (const f of mdFiles) {
    const content = fs.readFileSync(f.full, 'utf8');
    // Ignora blocos de código fenced ao checar links
    const withoutFences = content.replace(/```[\s\S]*?```/g, '');
    let m;
    linkRe.lastIndex = 0;
    while ((m = linkRe.exec(withoutFences)) !== null) {
      const href = m[1].trim();
      if (!href || href.startsWith('http://') || href.startsWith('https://') || href.startsWith('mailto:')) {
        continue;
      }
      if (href.startsWith('#')) {
        const frag = href.slice(1).toLowerCase();
        if (frag && !getSlugs(f.full).has(frag)) {
          errors.push({ file: f.rel, rule: 'BROKEN_INTERNAL_ANCHOR', link: href });
        }
        continue;
      }
      const [pathPart, fragPart] = href.split('#');
      const cleanHref = (pathPart || '').split('?')[0];
      if (!cleanHref) continue;
      const targetPath = path.resolve(path.dirname(f.full), cleanHref);
      if (!fs.existsSync(targetPath)) {
        errors.push({ file: f.rel, rule: 'BROKEN_INTERNAL_LINK', link: href });
      } else if (fragPart && targetPath.endsWith('.md')) {
        const frag = fragPart.split('?')[0].toLowerCase();
        if (frag && !getSlugs(targetPath).has(frag)) {
          errors.push({ file: f.rel, rule: 'BROKEN_INTERNAL_ANCHOR', link: href });
        }
      }
    }
  }

  // Verificações estruturais quando o alvo é o próprio repositório ExecutionInvestigation
  const fmaPath = path.join(root, 'fma.config.json');
  if (fs.existsSync(fmaPath)) {
    try {
      const fmaCfg = JSON.parse(fs.readFileSync(fmaPath, 'utf8'));
      if (fmaCfg?.profile === 'cli-distribution-tooling') {
        const componentDirs = [
          ...(fmaCfg.layers?.platform || []),
          ...(fmaCfg.layers?.features || []).map((feat) => (typeof feat === 'string' ? feat : feat.root)),
        ];
        for (const comp of componentDirs) {
          const readmeRel = `${comp}/README.md`;
          const readmeAbs = path.join(root, readmeRel);
          if (!fs.existsSync(readmeAbs) || fs.readFileSync(readmeAbs, 'utf8').trim().length === 0) {
            errors.push({ file: readmeRel, rule: 'MISSING_COMPONENT_README' });
          }
        }

        const verifyAllPath = path.join(root, 'scripts', 'verify-all.mjs');
        const qgDocPath = path.join(root, 'docs', 'how-to', 'quality-gates.md');
        if (fs.existsSync(verifyAllPath) && fs.existsSync(qgDocPath)) {
          const verifyAllSrc = fs.readFileSync(verifyAllPath, 'utf8');
          const qgDocSrc = fs.readFileSync(qgDocPath, 'utf8');
          const gateIds = [...new Set([...verifyAllSrc.matchAll(/['"](QG-[A-Z]+)['"]/g)].map((x) => x[1]))];
          for (const gateId of gateIds) {
            if (!qgDocSrc.includes(gateId)) {
              errors.push({ file: 'docs/how-to/quality-gates.md', rule: 'UNDOCUMENTED_QUALITY_GATE', gateId });
            }
          }
        }

        for (const f of mdFiles) {
          const isCanonicalDoc =
            ['README.md', 'README.en.md', 'AGENTS.md', 'CONTRIBUTING.md', 'SECURITY.md'].includes(f.rel) ||
            f.rel.startsWith('docs/') ||
            /^tools\/[^/]+\/README\.md$/.test(f.rel);
          if (isCanonicalDoc) {
            const raw = fs.readFileSync(f.full, 'utf8');
            if (/InvestigationExecute|investigation-execute/.test(raw)) {
              errors.push({ file: f.rel, rule: 'LEGACY_PROJECT_NAME_FOUND' });
            }
          }
        }

        const docsPrivate = walkFiles(path.join(root, 'docs'), null, root, true);
        for (const f of docsPrivate) {
          const base = path.basename(f.rel);
          if (base === '.env' || (base.startsWith('.env.') && !base.endsWith('.example')) || /\.(?:pem|key|p12|pfx)$/i.test(base)) {
            errors.push({ file: f.rel, rule: 'PRIVATE_FILE_IN_DOCS' });
          }
        }
      }
    } catch {
      // fma.config.json inválido é reportado pelo QG-CFG/QG-ARCH
    }
  }

  return {
    status: errors.length === 0 ? 'PASS' : 'FAIL',
    ok: errors.length === 0,
    target: root,
    checkedMarkdownFiles: mdFiles.length,
    errors,
  };
}

/**
 * QG-CONT: Valida Dockerfiles, `compose.yaml` (via `docker compose config --quiet`) e manifestos `sbxenv.yaml`.
 *
 * @param {{ target: string }} options
 */
export function checkContainers({ target }) {
  const root = path.resolve(target);
  if (!fs.existsSync(root)) {
    return { status: 'BLOCKED', ok: false, target: root, errors: ['TARGET_NOT_FOUND'] };
  }

  const allFiles = walkFiles(root, null, root, true).filter((f) => !f.rel.startsWith('dist/'));
  const composeFiles = allFiles.filter((f) => ['compose.yaml', 'compose.yml', 'docker-compose.yml', 'docker-compose.yaml'].includes(path.basename(f.rel)));
  const dockerfiles = allFiles.filter(
    (f) => path.basename(f.rel).startsWith('Dockerfile') && !path.basename(f.rel).endsWith('.dockerignore'),
  );
  const sbxFiles = allFiles.filter((f) => path.basename(f.rel) === 'sbxenv.yaml');

  if (composeFiles.length === 0 && dockerfiles.length === 0 && sbxFiles.length === 0) {
    return { status: 'NOT_APPLICABLE', ok: true, target: root, errors: [], warnings: [] };
  }

  const errors = [];
  const warnings = [];
  const dockerBin = probeBinary('docker', ['compose', 'version']);
  const sbxBin = probeBinary('sbx', ['--version']);

  if (composeFiles.length > 0) {
    if (!dockerBin.present) {
      return {
        status: 'BLOCKED',
        ok: false,
        target: root,
        errors: ['DOCKER_COMPOSE_NOT_AVAILABLE'],
        warnings,
      };
    }
    for (const cf of composeFiles) {
      const res = spawnSync('docker', ['compose', '-f', cf.full, 'config', '--quiet'], { cwd: path.dirname(cf.full), encoding: 'utf8' });
      if (res.status !== 0) {
        errors.push({ file: cf.rel, rule: 'COMPOSE_CONFIG_INVALID', message: (res.stderr || res.stdout || '').trim() });
      }
      const raw = fs.readFileSync(cf.full, 'utf8').replace(/^\s*#.*$/gm, '');
      if (raw.includes('/var/run/docker.sock')) {
        errors.push({ file: cf.rel, rule: 'DOCKER_SOCKET_MOUNT_FORBIDDEN' });
      }
    }
  }

  for (const df of dockerfiles) {
    const raw = fs.readFileSync(df.full, 'utf8');
    if (!/^\s*USER\s+(?!root\b)/m.test(raw)) {
      errors.push({ file: df.rel, rule: 'DOCKERFILE_NON_ROOT_USER_REQUIRED' });
    }
    if (/^\s*(?:ENV|ARG)\s+.*(?:SECRET|PASSWORD|TOKEN|API_KEY)\s*=/im.test(raw)) {
      errors.push({ file: df.rel, rule: 'DOCKERFILE_HARDCODED_SECRET' });
    }
    const ignoreSibling = path.join(path.dirname(df.full), '.dockerignore');
    if (!fs.existsSync(ignoreSibling)) {
      warnings.push({ file: df.rel, rule: 'MISSING_SIBLING_DOCKERIGNORE' });
    }
  }

  for (const sf of sbxFiles) {
    const raw = fs.readFileSync(sf.full, 'utf8').replace(/^\s*#.*$/gm, '');
    if (!/schemaVersion\s*:/.test(raw)) {
      errors.push({ file: sf.rel, rule: 'SBX_SCHEMA_VERSION_REQUIRED' });
    }
    if (raw.includes('/var/run/docker.sock')) {
      errors.push({ file: sf.rel, rule: 'SBX_DOCKER_SOCKET_FORBIDDEN' });
    }
  }

  return {
    status: errors.length === 0 ? 'PASS' : 'FAIL',
    ok: errors.length === 0,
    target: root,
    checkedCompose: composeFiles.length,
    checkedDockerfiles: dockerfiles.length,
    checkedSbx: sbxFiles.length,
    optionalTools: {
      dockerCompose: { status: dockerBin.present ? 'PASS' : 'NOT_RUN' },
      sbx: { status: sbxBin.present ? 'PASS' : 'NOT_RUN' },
    },
    errors,
    warnings,
  };
}

function parseFrontmatter(content) {
  const m = content.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!m) return null;
  const fm = {};
  const lines = m[1].split(/\r?\n/);
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const kv = line.match(/^([a-zA-Z0-9_-]+):\s*(.*)$/);
    if (!kv) continue;
    const key = kv[1];
    let val = kv[2].trim();
    if (val === '>-' || val === '|') {
      const multi = [];
      while (i + 1 < lines.length && /^\s+/.test(lines[i + 1])) {
        i += 1;
        multi.push(lines[i].trim());
      }
      val = multi.join(' ');
    } else {
      val = val.replace(/^['"]|['"]$/g, '');
    }
    fm[key] = val;
  }
  return fm;
}

/**
 * QG-HARN: Validador portátil de agentes, skills e `.agents/hooks.json`.
 *
 * @param {{ target: string }} options
 */
export function checkHarness({ target }) {
  const root = path.resolve(target);
  if (!fs.existsSync(root)) {
    return { status: 'BLOCKED', ok: false, target: root, errors: ['TARGET_NOT_FOUND'] };
  }

  const errors = [];
  let checkedAgents = 0;
  let checkedSkills = 0;

  const hooksPath = path.join(root, '.agents', 'hooks.json');
  if (fs.existsSync(hooksPath)) {
    try {
      const hooksObj = JSON.parse(fs.readFileSync(hooksPath, 'utf8'));
      const agentsDirAbs = path.join(root, '.agents');
      for (const group of Object.values(hooksObj || {})) {
        if (!group || typeof group !== 'object') continue;
        for (const entries of Object.values(group)) {
          if (!Array.isArray(entries)) continue;
          for (const entry of entries) {
            const cmd = typeof entry?.command === 'string' ? entry.command : '';
            const scriptToken = cmd.trim().split(/\s+/).find((p) => p.endsWith('.mjs') || p.endsWith('.js'));
            if (scriptToken && !fs.existsSync(path.resolve(agentsDirAbs, scriptToken))) {
              errors.push({ file: '.agents/hooks.json', rule: 'HOOK_SCRIPT_MISSING', target: scriptToken });
            }
          }
        }
      }
    } catch (err) {
      errors.push({ file: '.agents/hooks.json', rule: 'INVALID_HOOKS_JSON', message: err.message });
    }
  }

  const agentsDir = path.join(root, '.agents', 'agents');
  if (fs.existsSync(agentsDir)) {
    for (const file of fs.readdirSync(agentsDir).sort()) {
      if (!file.endsWith('.md')) continue;
      checkedAgents += 1;
      const rel = `.agents/agents/${file}`;
      const content = fs.readFileSync(path.join(agentsDir, file), 'utf8');
      const fm = parseFrontmatter(content);
      const expectedName = file.replace(/\.md$/, '');
      if (!fm || fm.name !== expectedName) {
        errors.push({ file: rel, rule: 'AGENT_NAME_MISMATCH' });
      }
      if (!fm?.description || fm.description.length < 30 || fm.description.length > 350) {
        errors.push({ file: rel, rule: 'AGENT_DESCRIPTION_LENGTH' });
      }
      if (/\{\{[^}]+\}\}|\[TODO\]|\[TBD\]|<!--\s*Preencher/i.test(content)) {
        errors.push({ file: rel, rule: 'PLACEHOLDER_FOUND' });
      }
    }
  }

  for (const skillRootRel of ['.agents/skills', 'tools/starter-kit/skills', 'templates/starter-kit/skills']) {
    const skillRoot = path.join(root, skillRootRel);
    if (!fs.existsSync(skillRoot)) continue;
    for (const dir of fs.readdirSync(skillRoot).sort()) {
      const dirAbs = path.join(skillRoot, dir);
      if (!fs.statSync(dirAbs).isDirectory()) continue;
      const skillFile = path.join(dirAbs, 'SKILL.md');
      const rel = `${skillRootRel}/${dir}/SKILL.md`;
      if (!fs.existsSync(skillFile)) {
        errors.push({ file: rel, rule: 'MISSING_SKILL_MD' });
        continue;
      }
      checkedSkills += 1;
      const content = fs.readFileSync(skillFile, 'utf8');
      const fm = parseFrontmatter(content);
      if (!fm || fm.name !== dir) {
        errors.push({ file: rel, rule: 'SKILL_NAME_MISMATCH' });
      }
      if (!fm?.description || fm.description.length < 40 || fm.description.length > 400) {
        errors.push({ file: rel, rule: 'SKILL_DESCRIPTION_LENGTH' });
      }
      if (/\{\{[^}]+\}\}|\[TODO\]|\[TBD\]|<!--\s*Preencher/i.test(content)) {
        errors.push({ file: rel, rule: 'PLACEHOLDER_FOUND' });
      }
    }
  }

  if (checkedAgents === 0 && checkedSkills === 0 && !fs.existsSync(hooksPath)) {
    return { status: 'NOT_APPLICABLE', ok: true, target: root, checkedAgents: 0, checkedSkills: 0, errors: [] };
  }

  return {
    status: errors.length === 0 ? 'PASS' : 'FAIL',
    ok: errors.length === 0,
    target: root,
    checkedAgents,
    checkedSkills,
    errors,
  };
}

/**
 * QG-PUB: Verifica prontidão mínima para publicação pública no GitHub.
 *
 * @param {{ target: string }} options
 */
export function checkPublication({ target }) {
  const root = path.resolve(target);
  if (!fs.existsSync(root)) {
    return { status: 'BLOCKED', ok: false, target: root, errors: ['TARGET_NOT_FOUND'] };
  }

  const errors = [];
  const warnings = [];
  for (const reqFile of ['README.md', 'CONTRIBUTING.md', 'SECURITY.md', 'CHANGELOG.md', '.gitignore']) {
    if (!fs.existsSync(path.join(root, reqFile))) {
      errors.push({ file: reqFile, rule: 'MISSING_PUBLICATION_FILE' });
    }
  }

  if (!fs.existsSync(path.join(root, 'LICENSE'))) {
    warnings.push({ file: 'LICENSE', rule: 'LICENSE_PENDING_MAINTAINER_DECISION' });
  }

  if (fs.existsSync(path.join(root, '.git'))) {
    const ls = spawnSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8' });
    if (ls.error || ls.status !== 0) {
      return {
        status: 'BLOCKED',
        ok: false,
        target: root,
        errors: [{ file: '.git', rule: 'GIT_EXECUTION_FAILED', message: (ls.stderr || 'git ls-files failed').trim() }],
        warnings,
      };
    }
    for (const tracked of ls.stdout.split('\0').filter(Boolean)) {
      const base = path.basename(tracked);
      if (
        tracked.startsWith('records/') ||
        tracked.startsWith('.local/') ||
        base === '.env' ||
        (base.startsWith('.env.') && !tracked.endsWith('.example'))
      ) {
        errors.push({ file: tracked, rule: 'SENSITIVE_OR_RUNTIME_FILE_TRACKED' });
      }
    }

    // Regra mecânica de atualização do CHANGELOG.md quando há mudanças em código/contrato
    const changedFiles = new Set();
    const branchRes = spawnSync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { cwd: root, encoding: 'utf8' });
    const currentBranch = branchRes.status === 0 ? branchRes.stdout.trim() : '';
    if (currentBranch && currentBranch !== 'main') {
      for (const baseRef of ['main', 'origin/main']) {
        const refCheck = spawnSync('git', ['rev-parse', '--verify', baseRef], { cwd: root, encoding: 'utf8' });
        if (refCheck.status === 0) {
          const diffRes = spawnSync('git', ['diff', '--name-only', `${baseRef}...HEAD`], { cwd: root, encoding: 'utf8' });
          if (diffRes.status === 0) {
            for (const f of diffRes.stdout.split(/\r?\n/).filter(Boolean)) {
              changedFiles.add(f);
            }
          }
          break;
        }
      }
    }
    const statusRes = spawnSync('git', ['status', '--porcelain'], { cwd: root, encoding: 'utf8' });
    if (statusRes.status === 0) {
      for (const line of statusRes.stdout.split(/\r?\n/).filter(Boolean)) {
        const filePart = line.slice(3).trim();
        const finalPath = filePart.includes(' -> ') ? filePart.split(' -> ').pop().trim() : filePart;
        if (finalPath) changedFiles.add(finalPath);
      }
    }

    const codeOrContractChanged = [...changedFiles].some((f) =>
      /^(?:bin|scripts|tools|templates)\/|^(?:package\.json|fma\.config\.json)$/.test(f),
    );
    if (codeOrContractChanged) {
      const changelogPath = path.join(root, 'CHANGELOG.md');
      const hasSectionEntry =
        fs.existsSync(changelogPath) &&
        /^##\s+\[[^\]]+\][\s\S]*?\n-\s+\S/m.test(fs.readFileSync(changelogPath, 'utf8'));
      if (!changedFiles.has('CHANGELOG.md') || !hasSectionEntry) {
        errors.push({ file: 'CHANGELOG.md', rule: 'CHANGELOG_NOT_UPDATED' });
      }
    }
  }

  return {
    status: errors.length === 0 ? 'PASS' : 'FAIL',
    ok: errors.length === 0,
    target: root,
    errors,
    warnings,
  };
}
