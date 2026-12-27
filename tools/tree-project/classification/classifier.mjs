/**
 * @fileoverview Classificador físico determinístico de recursos (`classification/classifier.mjs`).
 *
 * Classifica nós por evidência física/convencional sem acoplar regras arquiteturais
 * específicas (como FMA, DDD ou Clean Architecture).
 */

/**
 * Classifica um recurso físico do projeto.
 *
 * @param {{ relPath: string, name: string, type: string, rules?: Array<{ prefix?: string, suffix?: string, classification: string }> }} input Metadados do nó.
 * @returns {{ classification: string, origin: 'convention'|'declared-rule'|'explicit' }} Classificação e origem.
 */
export function classifyResource({ relPath, name, type, rules = [] }) {
  const norm = String(relPath || '').replace(/\\/g, '/').replace(/^\/+/, '');
  const lower = norm.toLowerCase();
  const base = String(name || '').toLowerCase();

  for (const r of rules) {
    if (r?.classification && ((r.prefix && norm.startsWith(r.prefix)) || (r.suffix && norm.endsWith(r.suffix)))) {
      return { classification: r.classification, origin: 'declared-rule' };
    }
  }

  if (type === 'project') {
    return { classification: 'configuration', origin: 'convention' };
  }

  if (
    lower === '.local' ||
    lower.startsWith('.local/') ||
    base === '.env' ||
    base === '.env.local' ||
    (base.startsWith('.env.') && base !== '.env.example') ||
    base === '.lab-context-pointer.md'
  ) {
    return { classification: 'private', origin: 'convention' };
  }

  if (lower === 'node_modules' || lower.startsWith('node_modules/') || lower.includes('/node_modules/')) {
    return { classification: 'dependency', origin: 'convention' };
  }

  if (
    lower === 'dist' ||
    lower.startsWith('dist/') ||
    lower === 'build' ||
    lower.startsWith('build/') ||
    lower === 'coverage' ||
    lower.startsWith('coverage/')
  ) {
    return { classification: 'generated', origin: 'convention' };
  }

  if (type === 'directory') {
    if (lower === 'tests' || lower.startsWith('tests/') || lower.includes('/tests/')) {
      return { classification: 'test', origin: 'convention' };
    }
    if (lower === 'docs' || lower.startsWith('docs/')) {
      return { classification: 'documentation', origin: 'convention' };
    }
    if (lower === 'templates' || lower.startsWith('templates/')) {
      return { classification: 'template', origin: 'convention' };
    }
    if (lower === 'integrations' || lower.startsWith('integrations/')) {
      return { classification: 'integration', origin: 'convention' };
    }
    if (lower === 'scripts' || lower.startsWith('scripts/') || lower === 'bin' || lower.startsWith('bin/')) {
      return { classification: 'script', origin: 'convention' };
    }
    return { classification: 'source', origin: 'convention' };
  }

  if (lower.includes('.test.') || lower.includes('.spec.') || lower.startsWith('tests/') || lower.includes('/tests/')) {
    return { classification: 'test', origin: 'convention' };
  }

  if (base.endsWith('.schema.json') || base.endsWith('.contract.json') || lower.startsWith('docs/contracts/')) {
    return { classification: 'contract', origin: 'convention' };
  }

  if (lower.startsWith('templates/') || base.endsWith('.template') || base.endsWith('.tmpl')) {
    return { classification: 'template', origin: 'convention' };
  }

  if (lower.startsWith('integrations/')) {
    return { classification: 'integration', origin: 'convention' };
  }

  if (base.endsWith('.md') || base.endsWith('.mdx') || lower.startsWith('docs/')) {
    return { classification: 'documentation', origin: 'convention' };
  }

  if (lower.startsWith('scripts/') || lower.startsWith('bin/') || base.endsWith('.sh') || base.endsWith('.ps1')) {
    return { classification: 'script', origin: 'convention' };
  }

  if (
    base === 'package.json' ||
    base === 'package-lock.json' ||
    base === 'tsconfig.json' ||
    base === 'dockerfile' ||
    base === '.gitignore' ||
    base === '.dockerignore' ||
    base.endsWith('.json') ||
    base.endsWith('.yaml') ||
    base.endsWith('.yml') ||
    base.endsWith('.toml')
  ) {
    return { classification: 'configuration', origin: 'convention' };
  }

  if (/\.(?:mjs|js|cjs|ts|mts|cts|py|go|rs|java|css|html)$/.test(base)) {
    return { classification: 'source', origin: 'convention' };
  }

  return { classification: 'unknown', origin: 'convention' };
}
