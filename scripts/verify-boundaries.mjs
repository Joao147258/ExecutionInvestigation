#!/usr/bin/env node
/**
 * @fileoverview Verificador estático de fronteiras FMA (`verify-boundaries.mjs`).
 *
 * Regras verificadas em `apps/<app>/src/` e `tools/`:
 * 1. `platform/` nunca importa de `features/`.
 * 2. `features/<A>/` nunca importa arquivos internos de `features/<B>/`
 *    (apenas a fronteira pública `index.*` é permitida).
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

function getArgValue(args, flag) {
  const idx = args.indexOf(flag);
  if (idx === -1) return null;
  if (args[idx + 1] && !args[idx + 1].startsWith('--')) return args[idx + 1];
  return null;
}

const CODE_EXTS = new Set(['.mjs', '.js', '.ts', '.mts', '.cts']);
const IGNORE_DIRS = new Set(['.git', 'node_modules', 'dist', 'records', 'target', 'build']);

function walkCodeFiles(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const name of fs.readdirSync(dir).sort()) {
    if (IGNORE_DIRS.has(name)) continue;
    const full = path.join(dir, name);
    const st = fs.lstatSync(full);
    if (st.isDirectory()) {
      walkCodeFiles(full, out);
    } else if (st.isFile() && CODE_EXTS.has(path.extname(name))) {
      out.push(full);
    }
  }
  return out;
}

function extractRelativeImports(source) {
  const specs = [];
  const esRe = /(?:import|export)\s+(?:[^'"]*?\s+from\s+)?['"](\.[^'"]+)['"]/g;
  const dynRe = /import\(\s*['"](\.[^'"]+)['"]\s*\)/g;
  const cjsRe = /require\(\s*['"](\.[^'"]+)['"]\s*\)/g;
  for (const re of [esRe, dynRe, cjsRe]) {
    let m;
    while ((m = re.exec(source)) !== null) {
      specs.push(m[1]);
    }
  }
  return specs;
}

function resolveImportPath(fromFile, spec) {
  const base = path.resolve(path.dirname(fromFile), spec);
  if (fs.existsSync(base) && fs.statSync(base).isFile()) return base;
  for (const ext of ['.mjs', '.js', '.ts', '.mts']) {
    if (fs.existsSync(`${base}${ext}`)) return `${base}${ext}`;
  }
  for (const ext of ['.mjs', '.js', '.ts']) {
    const idx = path.join(base, `index${ext}`);
    if (fs.existsSync(idx)) return idx;
  }
  return base;
}

function classifyLayer(root, filePath) {
  const rel = path.relative(root, filePath).split(path.sep).join('/');
  // apps/<app>/src/platform/... or apps/<app>/src/features/<name>/...
  const appPlatform = rel.match(/^apps\/([^/]+)\/src\/platform\//);
  if (appPlatform) return { scope: `app:${appPlatform[1]}`, layer: 'platform', feature: null, rel };

  const appFeature = rel.match(/^apps\/([^/]+)\/src\/features\/([^/]+)\//);
  if (appFeature) return { scope: `app:${appFeature[1]}`, layer: 'features', feature: appFeature[2], rel };

  // tools/platform/... or tools/features/<name>/...
  if (rel.startsWith('tools/platform/')) return { scope: 'tools', layer: 'platform', feature: null, rel };
  const toolFeature = rel.match(/^tools\/features\/([^/]+)\//);
  if (toolFeature) return { scope: 'tools', layer: 'features', feature: toolFeature[1], rel };

  return { scope: null, layer: null, feature: null, rel };
}

export function verifyBoundaries({ target }) {
  const root = path.resolve(target);
  if (!fs.existsSync(root)) {
    return { status: 'BLOCKED', ok: false, target: root, checkedFiles: 0, violations: ['TARGET_NOT_FOUND'] };
  }

  const scanRoots = [];
  const appsDir = path.join(root, 'apps');
  if (fs.existsSync(appsDir)) {
    for (const app of fs.readdirSync(appsDir).sort()) {
      const srcDir = path.join(appsDir, app, 'src');
      if (fs.existsSync(srcDir)) scanRoots.push(srcDir);
    }
  }
  const toolsDir = path.join(root, 'tools');
  if (fs.existsSync(toolsDir)) scanRoots.push(toolsDir);

  const files = [];
  for (const r of scanRoots) walkCodeFiles(r, files);

  const layeredFiles = files.filter((f) => classifyLayer(root, f).layer !== null);
  if (layeredFiles.length === 0) {
    return {
      status: 'NOT_APPLICABLE',
      ok: true,
      target: root,
      checkedFiles: files.length,
      violations: [],
    };
  }

  const violations = [];
  for (const file of layeredFiles) {
    const srcInfo = classifyLayer(root, file);
    const content = fs.readFileSync(file, 'utf8');
    const specs = extractRelativeImports(content);

    for (const spec of specs) {
      const resolved = resolveImportPath(file, spec);
      const dstInfo = classifyLayer(root, resolved);
      if (!dstInfo.layer) continue;

      if (srcInfo.layer === 'platform' && dstInfo.layer === 'features') {
        violations.push({
          rule: 'PLATFORM_MUST_NOT_IMPORT_FEATURES',
          file: srcInfo.rel,
          imports: dstInfo.rel,
        });
      }

      if (
        srcInfo.layer === 'features' &&
        dstInfo.layer === 'features' &&
        srcInfo.scope === dstInfo.scope &&
        srcInfo.feature !== dstInfo.feature
      ) {
        const baseName = path.basename(dstInfo.rel);
        const isPublicIndex = /^index\.(mjs|js|ts|mts)$/.test(baseName);
        if (!isPublicIndex) {
          violations.push({
            rule: 'CROSS_FEATURE_INTERNAL_IMPORT',
            file: srcInfo.rel,
            imports: dstInfo.rel,
          });
        }
      }
    }
  }

  return {
    status: violations.length === 0 ? 'PASS' : 'FAIL',
    ok: violations.length === 0,
    target: root,
    checkedFiles: layeredFiles.length,
    violations,
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const target = getArgValue(args, '--target') || process.cwd();
  const res = verifyBoundaries({ target });
  process.stdout.write(`${JSON.stringify(res, null, 2)}\n`);
  process.exitCode = res.ok ? 0 : 1;
}
