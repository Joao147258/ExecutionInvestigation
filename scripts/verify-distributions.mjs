#!/usr/bin/env node
/**
 * @fileoverview Verificador de integridade e inventário fechado de distribuições (`verify-distributions.mjs`).
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

function getArgValue(args, flag) {
  const idx = args.indexOf(flag);
  if (idx === -1) return null;
  if (args[idx + 1] && !args[idx + 1].startsWith('--')) return args[idx + 1];
  return null;
}

function sha256File(filePath) {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

function walkFiles(dir, baseDir = dir) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const name of fs.readdirSync(dir).sort()) {
    const full = path.join(dir, name);
    const st = fs.lstatSync(full);
    if (st.isDirectory()) {
      out.push(...walkFiles(full, baseDir));
    } else if (st.isFile()) {
      out.push(path.relative(baseDir, full).split(path.sep).join('/'));
    }
  }
  return out;
}

export function verifyDistributions({ target, distDir }) {
  const repoRoot = path.resolve(target);
  const distRoot = distDir ? path.resolve(distDir) : path.join(repoRoot, 'dist', 'starter-kit');
  const manifestPath = path.join(distRoot, 'distribution-manifest.json');

  if (!fs.existsSync(distRoot) || !fs.existsSync(manifestPath)) {
    return {
      status: 'BLOCKED',
      ok: false,
      distRoot,
      errors: ['DISTRIBUTION_OR_MANIFEST_MISSING'],
    };
  }

  let manifest;
  try {
    manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  } catch (err) {
    return {
      status: 'FAIL',
      ok: false,
      distRoot,
      errors: [`INVALID_MANIFEST_JSON:${err.message}`],
    };
  }

  const errors = [];
  const expectedSet = new Set(['distribution-manifest.json']);

  for (const entry of manifest.files || []) {
    expectedSet.add(entry.path);
    const distAbs = path.join(distRoot, entry.path);
    const srcAbs = path.join(repoRoot, entry.source);

    if (!fs.existsSync(distAbs)) {
      errors.push(`MISSING_DIST_FILE:${entry.path}`);
      continue;
    }
    const distHash = sha256File(distAbs);
    if (distHash !== entry.sha256) {
      errors.push(`DIST_HASH_MISMATCH:${entry.path}`);
    }
    if (!fs.existsSync(srcAbs)) {
      errors.push(`MISSING_SOURCE_FILE:${entry.source}`);
    } else if (sha256File(srcAbs) !== distHash) {
      errors.push(`SOURCE_DIST_DRIFT:${entry.path}`);
    }
  }

  // Detecta arquivos extras indevidos na árvore distribuída
  const actualFiles = walkFiles(distRoot);
  for (const rel of actualFiles) {
    if (!expectedSet.has(rel)) {
      errors.push(`UNEXPECTED_EXTRA_DIST_FILE:${rel}`);
    }
  }

  return {
    status: errors.length === 0 ? 'PASS' : 'FAIL',
    ok: errors.length === 0,
    distRoot,
    coreVersion: manifest.coreVersion || null,
    checkedCount: (manifest.files || []).length,
    errors,
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const target = getArgValue(args, '--target') || process.cwd();
  const distDir = getArgValue(args, '--dist-dir');
  const res = verifyDistributions({ target, distDir });
  process.stdout.write(`${JSON.stringify(res, null, 2)}\n`);
  process.exitCode = res.status === 'PASS' ? 0 : 1;
}
