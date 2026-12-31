/**
 * @fileoverview Empacotamento determinístico e leitura do manifesto da distribuição `dist/starter-kit/`.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_CORE_VERSION, DISTRIBUTION_MANIFEST_SCHEMA_VERSION } from '../contracts/constants.mjs';
import { sha256File } from '../ownership/backup.mjs';

const DEFAULT_REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

function readPackageVersion(repoRoot, fallbackVersion) {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(repoRoot, 'package.json'), 'utf8'));
    return pkg.version || fallbackVersion;
  } catch {
    return fallbackVersion;
  }
}

function collectFiles(dir, baseDir = dir) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const name of fs.readdirSync(dir).sort()) {
    const full = path.join(dir, name);
    const st = fs.statSync(full);
    if (st.isDirectory()) {
      out.push(...collectFiles(full, baseDir));
    } else if (st.isFile()) {
      out.push({
        full,
        rel: path.relative(baseDir, full).split(path.sep).join('/'),
      });
    }
  }
  return out;
}

/**
 * Resolve o diretório raiz da distribuição `dist/starter-kit/` a partir de origem explícita ou padrão.
 *
 * @param {string|null|undefined} explicitSource Caminho explícito da fonte distribuída.
 * @param {string} [defaultBaseRoot] Raiz base do repositório ou pacote instalado.
 * @returns {string} Caminho absoluto resolvido para a distribuição.
 */
export function resolveDistSourceRoot(explicitSource, defaultBaseRoot = DEFAULT_REPO_ROOT) {
  if (explicitSource) return path.resolve(explicitSource);
  const distCandidate = path.join(defaultBaseRoot, 'dist', 'starter-kit');
  if (fs.existsSync(path.join(distCandidate, 'distribution-manifest.json'))) {
    return distCandidate;
  }
  if (fs.existsSync(path.join(defaultBaseRoot, 'distribution-manifest.json'))) {
    return defaultBaseRoot;
  }
  return distCandidate;
}

/**
 * Carrega e valida o arquivo `distribution-manifest.json` a partir de `distRoot`.
 *
 * @param {string} distRoot Diretório raiz da distribuição.
 * @returns {{ ok: boolean, error: string|null, manifest: object|null }} Resultado do carregamento do manifesto.
 */
export function loadDistributionManifest(distRoot) {
  const manifestPath = path.join(distRoot, 'distribution-manifest.json');
  if (!fs.existsSync(manifestPath)) {
    return { ok: false, error: `DISTRIBUTION_MANIFEST_NOT_FOUND:${manifestPath}`, manifest: null };
  }
  try {
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    return { ok: true, error: null, manifest };
  } catch (err) {
    return { ok: false, error: `INVALID_DISTRIBUTION_MANIFEST:${err.message}`, manifest: null };
  }
}

/**
 * Gera deterministicamente a árvore `dist/starter-kit/` e o `distribution-manifest.json` v2.0.
 *
 * @param {{ repoRoot?: string, distRoot?: string, coreVersion?: string }} [options] Opções de empacotamento.
 * @returns {{ ok: boolean, distRoot: string, packageVersion: string, coreVersion: string, fileCount: number }} Resumo do build.
 */
export function buildStarterKit(options = {}) {
  const repoRoot = options.repoRoot ? path.resolve(options.repoRoot) : DEFAULT_REPO_ROOT;
  const distRoot = options.distRoot ? path.resolve(options.distRoot) : path.join(repoRoot, 'dist', 'starter-kit');
  const coreVersion = options.coreVersion || DEFAULT_CORE_VERSION;

  fs.rmSync(distRoot, { recursive: true, force: true });
  fs.mkdirSync(distRoot, { recursive: true });

  const mappings = [];

  // 1. Motor canônico execution-history
  for (const f of collectFiles(path.join(repoRoot, 'tools', 'execution-history'))) {
    mappings.push({
      sourceRel: `tools/execution-history/${f.rel}`,
      distRel: `tools/execution-history/${f.rel}`,
      module: 'execution-history',
      ownership: 'managed',
    });
  }

  // 2. Camada transversal tools/platform (necessária aos verificadores e scripts no consumidor)
  for (const f of collectFiles(path.join(repoRoot, 'tools', 'platform'))) {
    if (!f.rel.endsWith('.mjs')) continue;
    mappings.push({
      sourceRel: `tools/platform/${f.rel}`,
      distRel: `tools/platform/${f.rel}`,
      module: 'validation',
      ownership: 'managed',
    });
  }

  // 2a. Feature tools/starter-kit (necessária ao wrapper scripts/starter-kit/init.mjs)
  for (const f of collectFiles(path.join(repoRoot, 'tools', 'starter-kit'))) {
    if (!f.rel.endsWith('.mjs')) continue;
    if (f.rel.startsWith('tests/') || f.rel.startsWith('scaffolds/')) continue;
    mappings.push({
      sourceRel: `tools/starter-kit/${f.rel}`,
      distRel: `tools/starter-kit/${f.rel}`,
      module: 'base',
      ownership: 'managed',
    });
  }

  // 2b. Feature opcional tools/sandbox e script scripts/sandbox/manage.mjs
  for (const f of collectFiles(path.join(repoRoot, 'tools', 'sandbox'))) {
    if (!f.rel.endsWith('.mjs')) continue;
    mappings.push({
      sourceRel: `tools/sandbox/${f.rel}`,
      distRel: `tools/sandbox/${f.rel}`,
      module: 'sandbox',
      ownership: 'managed',
    });
  }
  const sandboxManage = 'scripts/sandbox/manage.mjs';
  if (fs.existsSync(path.join(repoRoot, sandboxManage))) {
    mappings.push({
      sourceRel: sandboxManage,
      distRel: sandboxManage,
      module: 'sandbox',
      ownership: 'managed',
    });
  }

  const labSchemaMappings = [
    {
      sourceRel: 'tools/labs/contracts/lab-template.schema.json',
      distRel: 'templates/labs/schemas/lab-template.schema.json',
    },
    {
      sourceRel: 'tools/labs/contracts/lab-runtime.schema.json',
      distRel: 'templates/labs/schemas/lab-runtime.schema.json',
    },
  ];
  for (const schemaMap of labSchemaMappings) {
    if (fs.existsSync(path.join(repoRoot, schemaMap.sourceRel))) {
      mappings.push({
        sourceRel: schemaMap.sourceRel,
        distRel: schemaMap.distRel,
        module: 'sandbox',
        ownership: 'managed',
      });
    }
  }

  // 3. Scripts do consumidor (history + starter-kit)
  for (const name of ['cli.mjs', 'on-stop.mjs', 'on-pre-invocation.mjs', 'init.mjs']) {
    mappings.push({
      sourceRel: `scripts/history/${name}`,
      distRel: `scripts/history/${name}`,
      module: 'execution-history',
      ownership: 'managed',
    });
  }

  const starterInit = 'scripts/starter-kit/init.mjs';
  if (fs.existsSync(path.join(repoRoot, starterInit))) {
    mappings.push({
      sourceRel: starterInit,
      distRel: starterInit,
      module: 'base',
      ownership: 'managed',
    });
  }

  const setupExclude = 'scripts/setup-local-exclude.mjs';
  if (fs.existsSync(path.join(repoRoot, setupExclude))) {
    mappings.push({
      sourceRel: setupExclude,
      distRel: setupExclude,
      module: 'validation',
      ownership: 'managed',
    });
  }

  // 4. Verificadores do consumidor
  const verifierSpecs = [
    { name: 'verify-config.mjs', module: 'validation' },
    { name: 'verify-portability.mjs', module: 'validation' },
    { name: 'verify-code.mjs', module: 'validation' },
    { name: 'verify-security.mjs', module: 'validation' },
    { name: 'verify-versioning.mjs', module: 'validation' },
    { name: 'verify-docs.mjs', module: 'validation' },
    { name: 'verify-containers.mjs', module: 'validation' },
    { name: 'verify-harness.mjs', module: 'validation' },
    { name: 'verify-boundaries.mjs', module: 'fma' },
    { name: 'verify-integration.mjs', module: 'execution-history' },
    { name: 'verify-all.mjs', module: 'validation' },
  ];
  for (const v of verifierSpecs) {
    const srcRel = `scripts/${v.name}`;
    if (fs.existsSync(path.join(repoRoot, srcRel))) {
      mappings.push({
        sourceRel: srcRel,
        distRel: srcRel,
        module: v.module,
        ownership: 'managed',
      });
    }
  }

  // 5. Skills portáteis
  const skillSpecs = [
    { name: 'repository-investigation', module: 'execution-history' },
    { name: 'execution-history-integration', module: 'execution-history' },
    { name: 'project-bootstrap', module: 'base' },
    { name: 'fma-architecture', module: 'fma' },
    { name: 'fma-validation', module: 'fma' },
    { name: 'quality-gates', module: 'validation' },
    { name: 'test-engineering', module: 'validation' },
    { name: 'docker-environment-management', module: 'containers' },
  ];
  for (const sk of skillSpecs) {
    const srcRel = `tools/starter-kit/skills/${sk.name}/SKILL.md`;
    if (fs.existsSync(path.join(repoRoot, srcRel))) {
      mappings.push({
        sourceRel: srcRel,
        distRel: `.agents/skills/${sk.name}/SKILL.md`,
        module: sk.module,
        ownership: 'managed',
      });
    }
  }

  // 6. Scaffolds do Starter Kit (módulos composáveis + raiz legada)
  for (const f of collectFiles(path.join(repoRoot, 'tools', 'starter-kit', 'scaffolds'))) {
    const legacyMatch = f.rel.match(/^legacy\/(.+)$/);
    if (legacyMatch) {
      mappings.push({
        sourceRel: `tools/starter-kit/scaffolds/${f.rel}`,
        distRel: legacyMatch[1],
        module: 'execution-history',
        ownership: 'scaffold',
      });
      continue;
    }

    const modMatch = f.rel.match(/^([^/]+)\/(.+)$/);
    if (modMatch) {
      mappings.push({
        sourceRel: `tools/starter-kit/scaffolds/${f.rel}`,
        distRel: `modules/${modMatch[1]}/${modMatch[2]}`,
        module: modMatch[1],
        targetRel: modMatch[2],
        ownership: 'scaffold',
      });
    }
  }

  mappings.sort((a, b) => a.distRel.localeCompare(b.distRel));

  const files = [];
  for (const m of mappings) {
    const srcAbs = path.join(repoRoot, m.sourceRel);
    const dstAbs = path.join(distRoot, m.distRel);
    fs.mkdirSync(path.dirname(dstAbs), { recursive: true });
    fs.copyFileSync(srcAbs, dstAbs);
    const entry = {
      path: m.distRel,
      source: m.sourceRel,
      module: m.module,
      ownership: m.ownership,
      sha256: sha256File(dstAbs),
    };
    if (m.targetRel) {
      entry.targetPath = m.targetRel;
    }
    files.push(entry);
  }

  const packageVersion = readPackageVersion(repoRoot, coreVersion);
  const manifest = {
    schemaVersion: DISTRIBUTION_MANIFEST_SCHEMA_VERSION,
    packageVersion,
    coreVersion,
    fileCount: files.length,
    files,
  };
  const manifestPath = path.join(distRoot, 'distribution-manifest.json');
  fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');

  return { ok: true, distRoot, packageVersion, coreVersion, fileCount: files.length };
}
