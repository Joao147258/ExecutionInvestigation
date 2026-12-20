#!/usr/bin/env node
/**
 * @fileoverview Gerador determinístico da distribuição `dist/starter-kit/`.
 *
 * Copia apenas os arquivos permitidos da fonte canônica (`tools/execution-history/`,
 * `scripts/history/`, verificadores de consumidor e `templates/starter-kit/`) e
 * gera `distribution-manifest.json` com inventário explícito e SHA-256.
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CORE_VERSION } from '../tools/execution-history/config.mjs';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST_ROOT = path.join(REPO_ROOT, 'dist', 'starter-kit');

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

  // 1. Motor canônico
  for (const f of collectFiles(path.join(REPO_ROOT, 'tools', 'execution-history'))) {
    mappings.push({
      sourceRel: `tools/execution-history/${f.rel}`,
      distRel: `tools/execution-history/${f.rel}`,
    });
  }

  // 2. Scripts do consumidor (exclui init? não, inclui cli.mjs, on-stop.mjs, init.mjs)
  for (const name of ['cli.mjs', 'on-stop.mjs', 'init.mjs']) {
    mappings.push({
      sourceRel: `scripts/history/${name}`,
      distRel: `scripts/history/${name}`,
    });
  }

  // 3. Verificadores do consumidor (se já criados)
  for (const name of ['verify-config.mjs', 'verify-integration.mjs']) {
    const srcPath = path.join(REPO_ROOT, 'scripts', name);
    if (fs.existsSync(srcPath)) {
      mappings.push({
        sourceRel: `scripts/${name}`,
        distRel: `scripts/${name}`,
      });
    }
  }

  // 4. Templates do Starter Kit
  for (const f of collectFiles(path.join(REPO_ROOT, 'templates', 'starter-kit'))) {
    mappings.push({
      sourceRel: `templates/starter-kit/${f.rel}`,
      distRel: f.rel,
    });
  }

  mappings.sort((a, b) => a.distRel.localeCompare(b.distRel));

  const files = [];
  for (const m of mappings) {
    const srcAbs = path.join(REPO_ROOT, m.sourceRel);
    const dstAbs = path.join(DIST_ROOT, m.distRel);
    fs.mkdirSync(path.dirname(dstAbs), { recursive: true });
    fs.copyFileSync(srcAbs, dstAbs);
    files.push({
      path: m.distRel,
      source: m.sourceRel,
      sha256: sha256File(dstAbs),
    });
  }

  const manifest = {
    schemaVersion: '1.0',
    coreVersion: CORE_VERSION,
    fileCount: files.length,
    files,
  };
  const manifestPath = path.join(DIST_ROOT, 'distribution-manifest.json');
  fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');

  return { ok: true, distRoot: DIST_ROOT, coreVersion: CORE_VERSION, fileCount: files.length };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const res = buildStarterKit();
  process.stdout.write(`${JSON.stringify(res, null, 2)}\n`);
}
