/**
 * @fileoverview Motor determinístico de verificação arquitetural FMA (`fma-verifier.mjs`).
 *
 * Separa o motor de análise (lexer de imports/exports, resolvedor de módulos,
 * detector de ciclos e avaliador de políticas) da política declarativa do projeto
 * (`fma.config.json`).
 *
 * Quando `fma.config.json` não existe, suporta detecção automática legada para
 * `apps/<app>/src/(app|platform|features)` e `tools/(platform|features)`.
 * Nunca retorna `PASS` quando `fma.config.json` está presente mas nenhum arquivo
 * relevante foi analisado (`FMA_NO_FILES_ANALYZED`).
 */

import fs from 'node:fs';
import { builtinModules } from 'node:module';
import path from 'node:path';

const DEFAULT_EXTENSIONS = ['.mjs', '.js', '.ts', '.mts', '.cts', '.cjs', '.tsx', '.jsx'];
const DEFAULT_IGNORE_DIRS = new Set(['.git', 'node_modules', 'dist', 'records', 'target', 'build', 'coverage']);
const DEFAULT_ENTRYPOINTS = ['index.mjs', 'index.js', 'index.ts', 'index.mts'];
const BUILTIN_SET = new Set(builtinModules.flatMap((m) => [m, m.replace(/^node:/, '')]));

/**
 * Tokenizador léxico leve para JS/TS/ESM/CJS.
 * Ignora comentários (`//` e `/* ... *\/`) e preserva números de linha exatos,
 * evitando falsos positivos de regex em comentários ou literais de string.
 *
 * @param {string} source
 * @returns {Array<{ type: 'word'|'string'|'punct'|'template', value: string, line: number }>}
 */
export function tokenizeModuleSource(source) {
  const tokens = [];
  let i = 0;
  let line = 1;
  const len = source.length;

  while (i < len) {
    const ch = source[i];
    const next = source[i + 1];

    if (ch === '\n') {
      line += 1;
      i += 1;
      continue;
    }
    if (ch === ' ' || ch === '\t' || ch === '\r') {
      i += 1;
      continue;
    }

    // Comentário de linha
    if (ch === '/' && next === '/') {
      i += 2;
      while (i < len && source[i] !== '\n') i += 1;
      continue;
    }

    // Comentário de bloco
    if (ch === '/' && next === '*') {
      i += 2;
      while (i < len && !(source[i] === '*' && source[i + 1] === '/')) {
        if (source[i] === '\n') line += 1;
        i += 1;
      }
      i += 2;
      continue;
    }

    // String literal ('...' ou "...")
    if (ch === '\'' || ch === '"') {
      const quote = ch;
      const startLine = line;
      i += 1;
      let val = '';
      while (i < len && source[i] !== quote) {
        if (source[i] === '\\' && i + 1 < len) {
          val += source[i + 1];
          if (source[i + 1] === '\n') line += 1;
          i += 2;
          continue;
        }
        if (source[i] === '\n') {
          line += 1;
          break;
        }
        val += source[i];
        i += 1;
      }
      if (source[i] === quote) i += 1;
      tokens.push({ type: 'string', value: val, line: startLine });
      continue;
    }

    // Template literal (`...`) — tratado como opaco (não estaticamente resolúvel se tiver ${})
    if (ch === '`') {
      const startLine = line;
      i += 1;
      let val = '';
      let hasInterp = false;
      let braceDepth = 0;
      while (i < len) {
        const c = source[i];
        if (c === '\\' && i + 1 < len) {
          val += source[i + 1];
          if (source[i + 1] === '\n') line += 1;
          i += 2;
          continue;
        }
        if (c === '\n') line += 1;
        if (c === '$' && source[i + 1] === '{') {
          hasInterp = true;
          braceDepth = 1;
          i += 2;
          while (i < len && braceDepth > 0) {
            if (source[i] === '\n') line += 1;
            else if (source[i] === '{') braceDepth += 1;
            else if (source[i] === '}') braceDepth -= 1;
            i += 1;
          }
          continue;
        }
        if (c === '`') {
          i += 1;
          break;
        }
        val += c;
        i += 1;
      }
      tokens.push({ type: hasInterp ? 'template' : 'string', value: val, line: startLine });
      continue;
    }

    // Identificador / palavra-chave
    if (/[a-zA-Z_$]/.test(ch)) {
      const startLine = line;
      let val = ch;
      i += 1;
      while (i < len && /[a-zA-Z0-9_$]/.test(source[i])) {
        val += source[i];
        i += 1;
      }
      tokens.push({ type: 'word', value: val, line: startLine });
      continue;
    }

    // Pontuação relevante
    tokens.push({ type: 'punct', value: ch, line });
    i += 1;
  }

  return tokens;
}

/**
 * Extrai especificadores de import/export/require a partir de tokens léxicos.
 *
 * @param {string} source
 * @returns {Array<{ kind: 'import-static'|'reexport'|'import-dynamic-static'|'import-dynamic-unanalyzable'|'require-static'|'require-unanalyzable', spec: string|null, line: number, isTypeOnly: boolean }>}
 */
export function extractModuleDependencies(source) {
  const tokens = tokenizeModuleSource(source);
  const deps = [];

  for (let i = 0; i < tokens.length; i += 1) {
    const tok = tokens[i];
    const prev = i > 0 ? tokens[i - 1] : null;

    // Ignora propriedades de objeto (ex.: foo.import, foo.require)
    if (prev && prev.type === 'punct' && prev.value === '.') continue;

    // Dynamic import(...)
    if (tok.type === 'word' && tok.value === 'import' && tokens[i + 1]?.type === 'punct' && tokens[i + 1].value === '(') {
      const arg = tokens[i + 2];
      const close = tokens[i + 3];
      if (arg && arg.type === 'string' && close && close.type === 'punct' && close.value === ')') {
        deps.push({ kind: 'import-dynamic-static', spec: arg.value, line: tok.line, isTypeOnly: false });
      } else {
        deps.push({ kind: 'import-dynamic-unanalyzable', spec: null, line: tok.line, isTypeOnly: false });
      }
      continue;
    }

    // CommonJS require(...)
    if (tok.type === 'word' && tok.value === 'require' && tokens[i + 1]?.type === 'punct' && tokens[i + 1].value === '(') {
      const arg = tokens[i + 2];
      const close = tokens[i + 3];
      if (arg && arg.type === 'string' && close && close.type === 'punct' && close.value === ')') {
        deps.push({ kind: 'require-static', spec: arg.value, line: tok.line, isTypeOnly: false });
      } else {
        deps.push({ kind: 'require-unanalyzable', spec: null, line: tok.line, isTypeOnly: false });
      }
      continue;
    }

    // Static import ... [from 'spec'] or import 'spec'
    if (tok.type === 'word' && tok.value === 'import') {
      const next = tokens[i + 1];
      if (!next) continue;
      if (next.type === 'string') {
        deps.push({ kind: 'import-static', spec: next.value, line: tok.line, isTypeOnly: false });
        continue;
      }
      // import.meta
      if (next.type === 'punct' && next.value === '.') continue;

      let j = i + 1;
      let isTypeOnly = false;
      if (next.type === 'word' && next.value === 'type') {
        const afterType = tokens[i + 2];
        if (afterType && !(afterType.type === 'word' && afterType.value === 'from')) {
          isTypeOnly = true;
          j = i + 2;
        }
      }
      while (j < tokens.length) {
        const t = tokens[j];
        if (t.type === 'punct' && t.value === ';') break;
        if (t.type === 'word' && t.value === 'from' && tokens[j + 1]?.type === 'string') {
          deps.push({ kind: 'import-static', spec: tokens[j + 1].value, line: tok.line, isTypeOnly });
          i = j + 1;
          break;
        }
        j += 1;
      }
      continue;
    }

    // Re-export: export ... from 'spec'
    if (tok.type === 'word' && tok.value === 'export') {
      let j = i + 1;
      let isTypeOnly = false;
      if (tokens[j]?.type === 'word' && tokens[j].value === 'type') {
        isTypeOnly = true;
        j += 1;
      }
      // Só é re-export se houver '*' ou '{' seguido eventualmente de 'from'
      if (tokens[j]?.type === 'punct' && (tokens[j].value === '*' || tokens[j].value === '{')) {
        let braceDepth = 0;
        while (j < tokens.length) {
          const t = tokens[j];
          if (t.type === 'punct' && t.value === '{') braceDepth += 1;
          else if (t.type === 'punct' && t.value === '}') braceDepth = Math.max(0, braceDepth - 1);
          else if (t.type === 'punct' && t.value === ';' && braceDepth === 0) break;
          else if (braceDepth === 0 && t.type === 'word' && t.value === 'from' && tokens[j + 1]?.type === 'string') {
            deps.push({ kind: 'reexport', spec: tokens[j + 1].value, line: tok.line, isTypeOnly });
            i = j + 1;
            break;
          }
          j += 1;
        }
      }
    }
  }

  return deps;
}

function isBuiltinOrBarePackage(spec, tsconfigAliases, pkgImports) {
  if (!spec) return true;
  if (spec.startsWith('node:') || BUILTIN_SET.has(spec)) return true;
  if (spec.startsWith('./') || spec.startsWith('../') || spec === '.' || spec === '..') return false;
  if (spec.startsWith('/') || path.isAbsolute(spec)) return false;
  if (spec.startsWith('#') && pkgImports && Object.keys(pkgImports).length > 0) return false;
  if (tsconfigAliases && matchesTsAlias(spec, tsconfigAliases)) return false;
  return true;
}

function loadTsconfigAliases(root, tsconfigRel) {
  const candidates = tsconfigRel ? [path.resolve(root, tsconfigRel)] : [path.join(root, 'tsconfig.json')];
  for (const cfgPath of candidates) {
    if (!fs.existsSync(cfgPath)) continue;
    try {
      const raw = fs.readFileSync(cfgPath, 'utf8').replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, '');
      const parsed = JSON.parse(raw);
      const co = parsed?.compilerOptions || {};
      const baseUrl = co.baseUrl ? path.resolve(path.dirname(cfgPath), co.baseUrl) : path.dirname(cfgPath);
      const paths = co.paths || null;
      if (paths && typeof paths === 'object') {
        return { baseUrl, paths };
      }
    } catch {
      return null;
    }
  }
  return null;
}

function loadPackageImports(root) {
  const pkgPath = path.join(root, 'package.json');
  if (!fs.existsSync(pkgPath)) return null;
  try {
    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
    return pkg?.imports && typeof pkg.imports === 'object' ? pkg.imports : null;
  } catch {
    return null;
  }
}

function matchesTsAlias(spec, aliasCfg) {
  if (!aliasCfg?.paths) return null;
  for (const [pattern, targets] of Object.entries(aliasCfg.paths)) {
    if (!Array.isArray(targets) || targets.length === 0) continue;
    if (pattern.endsWith('/*')) {
      const prefix = pattern.slice(0, -1);
      if (spec.startsWith(prefix)) {
        const rest = spec.slice(prefix.length);
        return targets.map((t) => path.resolve(aliasCfg.baseUrl, t.replace(/\*$/, rest)));
      }
    } else if (pattern === spec) {
      return targets.map((t) => path.resolve(aliasCfg.baseUrl, t));
    }
  }
  return null;
}

function resolveCandidateFile(basePath, extensions) {
  if (fs.existsSync(basePath) && fs.statSync(basePath).isFile()) {
    return basePath;
  }
  for (const ext of extensions) {
    if (fs.existsSync(`${basePath}${ext}`) && fs.statSync(`${basePath}${ext}`).isFile()) {
      return `${basePath}${ext}`;
    }
  }
  for (const ext of extensions) {
    const idx = path.join(basePath, `index${ext}`);
    if (fs.existsSync(idx) && fs.statSync(idx).isFile()) {
      return idx;
    }
  }
  return null;
}

function resolveImportTarget({ root, fromFile, spec, extensions, tsconfigAliases, pkgImports }) {
  if (spec.startsWith('#') && pkgImports) {
    for (const [pat, targetVal] of Object.entries(pkgImports)) {
      const targetStr = typeof targetVal === 'string' ? targetVal : targetVal?.default;
      if (!targetStr) continue;
      if (pat === spec) {
        const abs = path.resolve(root, targetStr);
        const found = resolveCandidateFile(abs, extensions);
        return { resolved: found, attempted: abs, isExternalBoundary: !isInsideRoot(root, abs) };
      }
      if (pat.endsWith('/*') && spec.startsWith(pat.slice(0, -1))) {
        const rest = spec.slice(pat.slice(0, -1).length);
        const abs = path.resolve(root, targetStr.replace(/\*$/, rest));
        const found = resolveCandidateFile(abs, extensions);
        return { resolved: found, attempted: abs, isExternalBoundary: !isInsideRoot(root, abs) };
      }
    }
  }

  const aliasTargets = matchesTsAlias(spec, tsconfigAliases);
  if (aliasTargets) {
    for (const cand of aliasTargets) {
      const found = resolveCandidateFile(cand, extensions);
      if (found) return { resolved: found, attempted: cand, isExternalBoundary: !isInsideRoot(root, found) };
    }
    return { resolved: null, attempted: aliasTargets[0], isExternalBoundary: !isInsideRoot(root, aliasTargets[0]) };
  }

  const base = spec.startsWith('/') ? path.resolve(spec) : path.resolve(path.dirname(fromFile), spec);
  const external = !isInsideRoot(root, base);
  if (external) {
    return { resolved: null, attempted: base, isExternalBoundary: true };
  }
  const found = resolveCandidateFile(base, extensions);
  return { resolved: found, attempted: base, isExternalBoundary: false };
}

function isInsideRoot(root, targetPath) {
  const rel = path.relative(root, targetPath);
  return rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel);
}

function walkCodeFiles(dir, extensions, ignoreDirs, out = []) {
  if (!fs.existsSync(dir)) return out;
  const exts = new Set(extensions);
  for (const name of fs.readdirSync(dir).sort()) {
    if (ignoreDirs.has(name)) continue;
    const full = path.join(dir, name);
    const st = fs.lstatSync(full);
    if (st.isDirectory()) {
      walkCodeFiles(full, extensions, ignoreDirs, out);
    } else if (st.isFile() && exts.has(path.extname(name))) {
      out.push(full);
    }
  }
  return out;
}

function matchesGlobPrefix(relPath, pattern) {
  const norm = pattern.replace(/^\.\//, '').replace(/\/\*\*$/, '').replace(/\/\*$/, '');
  return relPath === norm || relPath.startsWith(`${norm}/`);
}

function classifyFromConfig(root, filePath, config) {
  const rel = path.relative(root, filePath).split(path.sep).join('/');

  if (config.profile === 'apps-platform-features') {
    const legacy = classifyLegacy(root, filePath);
    if (legacy.layer !== null) {
      return {
        ...legacy,
        entrypoints: config.entrypoints || legacy.entrypoints,
      };
    }
  }

  // 1. Platform
  for (const p of config.layers?.platform || []) {
    if (matchesGlobPrefix(rel, p)) {
      return { scope: 'root', layer: 'platform', feature: null, entrypoints: [], featureRoot: null, rel };
    }
  }

  // 2. App
  for (const a of config.layers?.app || []) {
    if (typeof a === 'string') {
      if (matchesGlobPrefix(rel, a)) {
        return { scope: 'root', layer: 'app', feature: null, entrypoints: [], featureRoot: null, rel };
      }
    } else if (a && typeof a === 'object') {
      const appRoot = (a.root || '').replace(/^\.\//, '').replace(/\/+$/, '');
      if (appRoot && (rel === appRoot || rel.startsWith(`${appRoot}/`))) {
        // Verifica subcamadas dentro do app
        const subRel = rel.slice(appRoot.length + 1);
        if (subRel.startsWith('platform/')) {
          return { scope: `app:${a.name || appRoot}`, layer: 'platform', feature: null, entrypoints: [], featureRoot: null, rel };
        }
        const fMatch = subRel.match(/^features\/([^/]+)\//);
        if (fMatch) {
          return {
            scope: `app:${a.name || appRoot}`,
            layer: 'features',
            feature: fMatch[1],
            entrypoints: a.entrypoints || config.entrypoints || DEFAULT_ENTRYPOINTS,
            featureRoot: `${appRoot}/features/${fMatch[1]}`,
            rel,
          };
        }
        return { scope: `app:${a.name || appRoot}`, layer: 'app', feature: null, entrypoints: [], featureRoot: null, rel };
      }
    }
  }

  // 3. Features explícitas
  for (const f of config.layers?.features || []) {
    const fRoot = (typeof f === 'string' ? f : f.root).replace(/^\.\//, '').replace(/\/+$/, '');
    const fName = typeof f === 'string' ? path.basename(fRoot) : (f.name || path.basename(fRoot));
    const scope = typeof f === 'string' ? 'root' : (f.scope || 'root');
    const entrypoints = (typeof f === 'object' && f.entrypoints) ? f.entrypoints : (config.entrypoints || DEFAULT_ENTRYPOINTS);
    if (rel === fRoot || rel.startsWith(`${fRoot}/`)) {
      return { scope, layer: 'features', feature: fName, entrypoints, featureRoot: fRoot, rel };
    }
  }

  return { scope: null, layer: null, feature: null, entrypoints: [], featureRoot: null, rel };
}

function classifyLegacy(root, filePath) {
  const rel = path.relative(root, filePath).split(path.sep).join('/');
  const appApp = rel.match(/^apps\/([^/]+)\/src\/app\//);
  if (appApp) return { scope: `app:${appApp[1]}`, layer: 'app', feature: null, entrypoints: DEFAULT_ENTRYPOINTS, featureRoot: null, rel };

  const appPlatform = rel.match(/^apps\/([^/]+)\/src\/platform\//);
  if (appPlatform) return { scope: `app:${appPlatform[1]}`, layer: 'platform', feature: null, entrypoints: DEFAULT_ENTRYPOINTS, featureRoot: null, rel };

  const appFeature = rel.match(/^apps\/([^/]+)\/src\/features\/([^/]+)\//);
  if (appFeature) {
    return {
      scope: `app:${appFeature[1]}`,
      layer: 'features',
      feature: appFeature[2],
      entrypoints: DEFAULT_ENTRYPOINTS,
      featureRoot: `apps/${appFeature[1]}/src/features/${appFeature[2]}`,
      rel,
    };
  }

  if (rel.startsWith('tools/platform/')) {
    return { scope: 'tools', layer: 'platform', feature: null, entrypoints: DEFAULT_ENTRYPOINTS, featureRoot: null, rel };
  }
  const toolFeature = rel.match(/^tools\/features\/([^/]+)\//);
  if (toolFeature) {
    return {
      scope: 'tools',
      layer: 'features',
      feature: toolFeature[1],
      entrypoints: DEFAULT_ENTRYPOINTS,
      featureRoot: `tools/features/${toolFeature[1]}`,
      rel,
    };
  }

  return { scope: null, layer: null, feature: null, entrypoints: [], featureRoot: null, rel };
}

function isPublicFeatureEntrypoint(dstInfo) {
  if (!dstInfo.featureRoot) return false;
  const relInsideFeature = dstInfo.rel.slice(dstInfo.featureRoot.length + 1);
  return dstInfo.entrypoints.includes(relInsideFeature);
}

function validateExceptions(exceptions, todayIso) {
  const valid = [];
  const errors = [];
  for (const ex of exceptions || []) {
    if (!ex || typeof ex !== 'object' || !ex.id || !ex.rule || !ex.from || !ex.justification || !ex.owner) {
      errors.push({
        rule: 'FMA_INVALID_EXCEPTION',
        severity: 'error',
        file: 'fma.config.json',
        line: null,
        specifier: ex?.id || '<unnamed>',
        resolvedTarget: null,
        boundary: 'exceptions',
        recommendation: 'Every architectural exception must define id, rule, from, justification, and owner.',
      });
      continue;
    }
    if (ex.reviewDate && ex.reviewDate < todayIso) {
      errors.push({
        rule: 'FMA_EXPIRED_EXCEPTION',
        severity: 'error',
        file: 'fma.config.json',
        line: null,
        specifier: ex.id,
        resolvedTarget: null,
        boundary: 'exceptions',
        recommendation: `Exception ${ex.id} expired on ${ex.reviewDate}; resolve the architectural debt or renew with justification.`,
      });
      continue;
    }
    valid.push(ex);
  }
  return { valid, errors };
}

function matchesException(exceptions, rule, fromRel, toRel) {
  return exceptions.some((ex) => {
    if (ex.rule !== rule) return false;
    const fromMatch = fromRel === ex.from || fromRel.startsWith(ex.from);
    const toMatch = !ex.to || toRel === ex.to || (toRel && toRel.startsWith(ex.to));
    return fromMatch && toMatch;
  });
}

function detectCycles(adjacency) {
  const WHITE = 0;
  const GRAY = 1;
  const BLACK = 2;
  const color = new Map();
  const stack = [];
  const cycles = [];
  const seenSignatures = new Set();

  function dfs(node) {
    color.set(node, GRAY);
    stack.push(node);

    const neighbors = [...(adjacency.get(node) || [])].sort();
    for (const next of neighbors) {
      const c = color.get(next) || WHITE;
      if (c === GRAY) {
        const idx = stack.indexOf(next);
        const cycle = [...stack.slice(idx), next];
        const sig = cycle.join('->');
        if (!seenSignatures.has(sig)) {
          seenSignatures.add(sig);
          cycles.push(cycle);
        }
      } else if (c === WHITE) {
        dfs(next);
      }
    }

    stack.pop();
    color.set(node, BLACK);
  }

  for (const node of [...adjacency.keys()].sort()) {
    if ((color.get(node) || WHITE) === WHITE) {
      dfs(node);
    }
  }

  return cycles;
}

/**
 * Executa a verificação arquitetural FMA sobre um diretório alvo.
 *
 * @param {{ target: string, configPath?: string, today?: string }} options
 * @returns {object}
 */
export function verifyFmaBoundaries({ target, configPath = null, today = null }) {
  const root = path.resolve(target);
  if (!fs.existsSync(root)) {
    return { status: 'BLOCKED', ok: false, target: root, checkedFiles: 0, violations: ['TARGET_NOT_FOUND'], warnings: [] };
  }

  const resolvedConfigPath = configPath ? path.resolve(root, configPath) : path.join(root, 'fma.config.json');
  const hasConfig = fs.existsSync(resolvedConfigPath);
  let config = null;

  if (hasConfig) {
    try {
      config = JSON.parse(fs.readFileSync(resolvedConfigPath, 'utf8'));
    } catch (err) {
      return {
        status: 'FAIL',
        ok: false,
        target: root,
        checkedFiles: 0,
        violations: [{
          rule: 'FMA_INVALID_CONFIG',
          severity: 'error',
          file: path.relative(root, resolvedConfigPath),
          line: null,
          specifier: null,
          resolvedTarget: null,
          boundary: 'config',
          recommendation: `Fix invalid JSON in fma.config.json: ${err.message}`,
        }],
        warnings: [],
      };
    }
  }

  const extensions = config?.extensions || DEFAULT_EXTENSIONS;
  const ignoreDirs = new Set([...(config?.excludeDirs || []), ...DEFAULT_IGNORE_DIRS]);
  const dynamicImportPolicy = config?.dynamicImportPolicy || 'error';
  const typeOnlyPolicy = config?.typeOnlyPolicy || 'same-as-value';
  const allowCrossApp = Boolean(config?.allowCrossApp);
  const todayIso = today || new Date().toISOString().slice(0, 10);

  const violations = [];
  const warnings = [];

  const exCheck = validateExceptions(config?.exceptions || [], todayIso);
  violations.push(...exCheck.errors);
  const activeExceptions = exCheck.valid;

  // Verifica drift de configuração declarada vs disco
  if (config) {
    const checkRoots = [
      ...(config.roots || []),
      ...(config.layers?.platform || []),
      ...(config.layers?.features || []).map((f) => (typeof f === 'string' ? f : f.root)),
    ];
    for (const r of checkRoots) {
      const clean = r.replace(/^\.\//, '').replace(/\/\*\*$/, '').replace(/\/\*$/, '');
      if (clean && !fs.existsSync(path.join(root, clean))) {
        violations.push({
          rule: 'FMA_CONFIG_DRIFT',
          severity: 'error',
          file: 'fma.config.json',
          line: null,
          specifier: r,
          resolvedTarget: clean,
          boundary: 'config',
          recommendation: `Declared path '${clean}' in fma.config.json does not exist on disk.`,
        });
      }
    }
  }

  // Coleta raízes de varredura
  const scanRoots = [];
  if (config?.roots && Array.isArray(config.roots)) {
    for (const r of config.roots) {
      const abs = path.resolve(root, r);
      if (fs.existsSync(abs)) scanRoots.push(abs);
    }
  } else {
    const appsDir = path.join(root, 'apps');
    if (fs.existsSync(appsDir)) {
      for (const app of fs.readdirSync(appsDir).sort()) {
        const srcDir = path.join(appsDir, app, 'src');
        if (fs.existsSync(srcDir)) scanRoots.push(srcDir);
      }
    }
    const toolsDir = path.join(root, 'tools');
    if (fs.existsSync(toolsDir)) scanRoots.push(toolsDir);
  }

  const allFiles = [];
  const seenFiles = new Set();
  for (const r of scanRoots) {
    for (const f of walkCodeFiles(r, extensions, ignoreDirs)) {
      if (!seenFiles.has(f)) {
        seenFiles.add(f);
        allFiles.push(f);
      }
    }
  }

  const classify = (f) => (config ? classifyFromConfig(root, f, config) : classifyLegacy(root, f));
  const layeredFiles = allFiles.filter((f) => classify(f).layer !== null);

  if (layeredFiles.length === 0) {
    if (hasConfig) {
      violations.push({
        rule: 'FMA_NO_FILES_ANALYZED',
        severity: 'error',
        file: 'fma.config.json',
        line: null,
        specifier: null,
        resolvedTarget: null,
        boundary: 'coverage',
        recommendation: 'fma.config.json is present, but 0 source files matched configured layers. Check roots and extensions.',
      });
      return {
        status: 'FAIL',
        ok: false,
        target: root,
        configMode: 'declarative',
        checkedFiles: 0,
        violations,
        warnings,
      };
    }
    return {
      status: 'NOT_APPLICABLE',
      ok: true,
      target: root,
      configMode: 'auto',
      checkedFiles: allFiles.length,
      violations: [],
      warnings: [],
    };
  }

  const tsconfigAliases = loadTsconfigAliases(root, config?.tsconfig);
  const pkgImports = loadPackageImports(root);
  const adjacency = new Map();

  for (const file of layeredFiles) {
    const srcInfo = classify(file);
    if (!adjacency.has(srcInfo.rel)) adjacency.set(srcInfo.rel, new Set());

    const content = fs.readFileSync(file, 'utf8');
    const deps = extractModuleDependencies(content);

    for (const dep of deps) {
      if (dep.kind === 'import-dynamic-unanalyzable' || dep.kind === 'require-unanalyzable') {
        if (dynamicImportPolicy === 'allow') continue;
        const issue = {
          rule: 'FMA_DYNAMIC_IMPORT_UNANALYZABLE',
          severity: dynamicImportPolicy === 'warn' ? 'warn' : 'error',
          file: srcInfo.rel,
          line: dep.line,
          specifier: '<dynamic>',
          resolvedTarget: null,
          boundary: 'static-analysis',
          recommendation: 'Replace non-literal dynamic import/require with a static import or explicitly allow in fma.config.json.',
        };
        if (issue.severity === 'warn') warnings.push(issue);
        else violations.push(issue);
        continue;
      }

      if (isBuiltinOrBarePackage(dep.spec, tsconfigAliases, pkgImports)) continue;

      const resolved = resolveImportTarget({
        root,
        fromFile: file,
        spec: dep.spec,
        extensions,
        tsconfigAliases,
        pkgImports,
      });

      if (resolved.isExternalBoundary) {
        violations.push({
          rule: 'FMA_BOUNDARY_ESCAPE',
          severity: 'error',
          file: srcInfo.rel,
          line: dep.line,
          specifier: dep.spec,
          resolvedTarget: resolved.attempted,
          boundary: 'project-root',
          recommendation: 'Keep all relative imports confined within the project root.',
        });
        continue;
      }

      if (!resolved.resolved) {
        violations.push({
          rule: 'FMA_UNRESOLVED_IMPORT',
          severity: 'error',
          file: srcInfo.rel,
          line: dep.line,
          specifier: dep.spec,
          resolvedTarget: path.relative(root, resolved.attempted).split(path.sep).join('/'),
          boundary: 'module-resolution',
          recommendation: `Target module '${dep.spec}' does not exist on disk.`,
        });
        continue;
      }

      const dstInfo = classify(resolved.resolved);
      const isTypeAllowed = dep.isTypeOnly && typeOnlyPolicy === 'allow-cross-feature-types';

      if (!isTypeAllowed) {
        adjacency.get(srcInfo.rel).add(dstInfo.rel);
      }

      const pushViolation = (rule, boundary, recommendation) => {
        if (matchesException(activeExceptions, rule, srcInfo.rel, dstInfo.rel)) return;
        violations.push({
          rule,
          severity: 'error',
          file: srcInfo.rel,
          line: dep.line,
          specifier: dep.spec,
          resolvedTarget: dstInfo.rel,
          boundary,
          recommendation,
        });
      };

      // Regra 1: platform nunca importa de features ou app
      if (srcInfo.layer === 'platform' && dstInfo.layer === 'features') {
        pushViolation(
          'FMA_PLATFORM_TO_FEATURE',
          `${srcInfo.layer} -> ${dstInfo.layer}`,
          `Platform module '${srcInfo.rel}' must not depend on ${dstInfo.layer} ('${dstInfo.rel}'). Invert the dependency via a port/callback.`,
        );
      }
      if (srcInfo.layer === 'platform' && dstInfo.layer === 'app') {
        pushViolation(
          'FMA_PLATFORM_TO_APP',
          `${srcInfo.layer} -> ${dstInfo.layer}`,
          `Platform module '${srcInfo.rel}' must not depend on app layer ('${dstInfo.rel}').`,
        );
      }

      // Regra 1b: features nunca importam de app
      if (srcInfo.layer === 'features' && dstInfo.layer === 'app') {
        pushViolation(
          'FMA_FEATURE_TO_APP',
          `${srcInfo.layer} -> ${dstInfo.layer}`,
          `Feature '${srcInfo.feature}' ('${srcInfo.rel}') must not depend on app layer ('${dstInfo.rel}').`,
        );
      }

      // Regra 2: cross-app import não autorizado
      if (
        !allowCrossApp &&
        srcInfo.scope &&
        dstInfo.scope &&
        srcInfo.scope.startsWith('app:') &&
        dstInfo.scope.startsWith('app:') &&
        srcInfo.scope !== dstInfo.scope
      ) {
        pushViolation(
          'FMA_CROSS_APP_IMPORT',
          `${srcInfo.scope} -> ${dstInfo.scope}`,
          `Application '${srcInfo.scope}' must not import directly from '${dstInfo.scope}'.`,
        );
      }

      // Regra 3: cross-feature internal import & re-export bypass
      if (
        dstInfo.layer === 'features' &&
        (srcInfo.layer !== 'features' || srcInfo.feature !== dstInfo.feature)
      ) {
        const isPublic = isPublicFeatureEntrypoint(dstInfo);
        if (!isPublic) {
          if (isTypeAllowed && srcInfo.layer === 'features') {
            // Permitido explicitamente apenas se policy == allow-cross-feature-types
          } else if (dep.kind === 'reexport') {
            pushViolation(
              'FMA_REEXPORT_BYPASS',
              `reexport -> ${dstInfo.feature} (internal)`,
              `Do not re-export internal file '${dstInfo.rel}' of feature '${dstInfo.feature}'. Re-export only from its public entrypoint.`,
            );
          } else if (srcInfo.layer === 'features' && srcInfo.scope === dstInfo.scope && srcInfo.feature !== dstInfo.feature) {
            pushViolation(
              'FMA_CROSS_FEATURE_INTERNAL',
              `${srcInfo.feature} -> ${dstInfo.feature} (internal)`,
              `Feature '${srcInfo.feature}' must import '${dstInfo.feature}' only via its declared public entrypoint (${dstInfo.entrypoints.join(', ')}).`,
            );
          } else if (srcInfo.layer === 'app') {
            // App também deve consumir features via entrypoint público (habilitado por padrão)
            const enforceAppEntrypoint = config?.enforceAppUsesFeatureEntrypoint !== false;
            if (enforceAppEntrypoint) {
              pushViolation(
                'FMA_CROSS_FEATURE_INTERNAL',
                `app -> ${dstInfo.feature} (internal)`,
                `App module '${srcInfo.rel}' must import feature '${dstInfo.feature}' via its public entrypoint (${dstInfo.entrypoints.join(', ')}).`,
              );
            }
          }
        }
      }
    }
  }

  // Regra 4: ciclos no grafo de dependências internas
  const cycles = detectCycles(adjacency);
  for (const cycle of cycles) {
    if (matchesException(activeExceptions, 'FMA_DEPENDENCY_CYCLE', cycle[0], cycle[1])) continue;
    violations.push({
      rule: 'FMA_DEPENDENCY_CYCLE',
      severity: 'error',
      file: cycle[0],
      line: null,
      specifier: cycle.join(' -> '),
      resolvedTarget: cycle[cycle.length - 1],
      boundary: 'acyclic-graph',
      recommendation: `Break dependency cycle: ${cycle.join(' -> ')}.`,
    });
  }

  return {
    status: violations.length === 0 ? 'PASS' : 'FAIL',
    ok: violations.length === 0,
    target: root,
    configMode: config ? 'declarative' : 'auto',
    checkedFiles: layeredFiles.length,
    violations,
    warnings,
  };
}
