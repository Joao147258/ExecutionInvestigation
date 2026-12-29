#!/usr/bin/env node
/**
 * @fileoverview Gerador determinístico da distribuição `dist/starter-kit/`.
 *
 * Copia apenas os arquivos permitidos da fonte canônica (`tools/execution-history/`,
 * `tools/platform/`, `scripts/history/`, `scripts/starter-kit/`, verificadores de consumidor,
 * skills portáteis e `templates/starter-kit/`) e gera `distribution-manifest.json`
 * (v2.0) com inventário explícito, `module`, `ownership` (`scaffold`|`managed`) e SHA-256.
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CORE_VERSION } from '../tools/execution-history/index.mjs';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST_ROOT = path.join(REPO_ROOT, 'dist', 'starter-kit');

function readPackageVersion() {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8'));
    return pkg.version || CORE_VERSION;
  } catch {
    return CORE_VERSION;
  }
}

function sha256File(filePath) {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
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

export function buildStarterKit() {
  fs.rmSync(DIST_ROOT, { recursive: true, force: true });
  fs.mkdirSync(DIST_ROOT, { recursive: true });

  const mappings = [];

  // 1. Motor canônico execution-history
  for (const f of collectFiles(path.join(REPO_ROOT, 'tools', 'execution-history'))) {
    mappings.push({
      sourceRel: `tools/execution-history/${f.rel}`,
      distRel: `tools/execution-history/${f.rel}`,
      module: 'execution-history',
      ownership: 'managed',
    });
  }

  // 2. Camada transversal tools/platform (necessária aos verificadores e scripts no consumidor)
  for (const f of collectFiles(path.join(REPO_ROOT, 'tools', 'platform'))) {
    if (!f.rel.endsWith('.mjs')) continue;
    mappings.push({
      sourceRel: `tools/platform/${f.rel}`,
      distRel: `tools/platform/${f.rel}`,
      module: 'validation',
      ownership: 'managed',
    });
  }

  // 2b. Feature opcional tools/sandbox e script scripts/sandbox/manage.mjs
  for (const f of collectFiles(path.join(REPO_ROOT, 'tools', 'sandbox'))) {
    if (!f.rel.endsWith('.mjs')) continue;
    mappings.push({
      sourceRel: `tools/sandbox/${f.rel}`,
      distRel: `tools/sandbox/${f.rel}`,
      module: 'sandbox',
      ownership: 'managed',
    });
  }
  const sandboxManage = 'scripts/sandbox/manage.mjs';
  if (fs.existsSync(path.join(REPO_ROOT, sandboxManage))) {
    mappings.push({
      sourceRel: sandboxManage,
      distRel: sandboxManage,
      module: 'sandbox',
      ownership: 'managed',
    });
  }
  const labSchemaSource = 'tools/labs/contracts/lab-template.schema.json';
  const labSchemaDist = 'templates/labs/schemas/lab-template.schema.json';
  if (fs.existsSync(path.join(REPO_ROOT, labSchemaSource))) {
    mappings.push({
      sourceRel: labSchemaSource,
      distRel: labSchemaDist,
      module: 'sandbox',
      ownership: 'managed',
    });
  }

  // 3. Scripts do consumidor (history + starter-kit)
  for (const name of ['cli.mjs', 'on-stop.mjs', 'init.mjs']) {
    mappings.push({
      sourceRel: `scripts/history/${name}`,
      distRel: `scripts/history/${name}`,
      module: 'execution-history',
      ownership: 'managed',
    });
  }

  const starterInit = 'scripts/starter-kit/init.mjs';
  if (fs.existsSync(path.join(REPO_ROOT, starterInit))) {
    mappings.push({
      sourceRel: starterInit,
      distRel: starterInit,
      module: 'base',
      ownership: 'managed',
    });
  }

  const setupExclude = 'scripts/setup-local-exclude.mjs';
  if (fs.existsSync(path.join(REPO_ROOT, setupExclude))) {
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
    if (fs.existsSync(path.join(REPO_ROOT, srcRel))) {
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
    const srcRel = `templates/starter-kit/skills/${sk.name}/SKILL.md`;
    if (fs.existsSync(path.join(REPO_ROOT, srcRel))) {
      mappings.push({
        sourceRel: srcRel,
        distRel: `.agents/skills/${sk.name}/SKILL.md`,
        module: sk.module,
        ownership: 'managed',
      });
    }
  }

  // 6. Templates do Starter Kit (raiz legada + módulos composáveis)
  for (const f of collectFiles(path.join(REPO_ROOT, 'templates', 'starter-kit'))) {
    if (f.rel.startsWith('skills/')) continue;
    const modMatch = f.rel.match(/^modules\/([^/]+)\/(.+)$/);
    if (modMatch) {
      mappings.push({
        sourceRel: `templates/starter-kit/${f.rel}`,
        distRel: f.rel,
        module: modMatch[1],
        targetRel: modMatch[2],
        ownership: 'scaffold',
      });
    } else {
      mappings.push({
        sourceRel: `templates/starter-kit/${f.rel}`,
        distRel: f.rel,
        module: 'execution-history',
        ownership: 'scaffold',
      });
    }
  }

  mappings.sort((a, b) => a.distRel.localeCompare(b.distRel));

  const files = [];
  for (const m of mappings) {
    const srcAbs = path.join(REPO_ROOT, m.sourceRel);
    const dstAbs = path.join(DIST_ROOT, m.distRel);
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

  const packageVersion = readPackageVersion();
  const manifest = {
    schemaVersion: '2.0',
    packageVersion,
    coreVersion: CORE_VERSION,
    fileCount: files.length,
    files,
  };
  const manifestPath = path.join(DIST_ROOT, 'distribution-manifest.json');
  fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');

  return { ok: true, distRoot: DIST_ROOT, packageVersion, coreVersion: CORE_VERSION, fileCount: files.length };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const res = buildStarterKit();
  process.stdout.write(`${JSON.stringify(res, null, 2)}\n`);
}
