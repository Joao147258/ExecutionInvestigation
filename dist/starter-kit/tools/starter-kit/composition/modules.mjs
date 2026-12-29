/**
 * @fileoverview Composição de módulos e seleção de entradas do Starter Kit.
 */

import { LEGACY_EXAMPLE_SKIP, MODULE_DEPENDENCIES } from '../contracts/constants.mjs';

/**
 * Faz o parse da lista de módulos informada via string separada por vírgulas.
 *
 * @param {string|null|undefined} rawModules Lista bruta de módulos (ex.: `"base,fma"`).
 * @returns {string[]} Lista deduplicada de módulos solicitados.
 */
export function parseModules(rawModules) {
  if (!rawModules) return ['base', 'validation'];
  const list = rawModules
    .split(',')
    .map((m) => m.trim())
    .filter(Boolean);
  return [...new Set(list)];
}

/**
 * Resolve dependências transitivas entre os módulos solicitados.
 *
 * @param {string[]} modules Módulos inicialmente solicitados.
 * @returns {{ resolvedModules: string[], autoAddedModules: string[], warnings: string[] }} Módulos resolvidos, adicionados automaticamente e avisos.
 */
export function resolveModuleDependencies(modules) {
  const resolved = new Set(modules);
  const autoAdded = [];
  let changed = true;
  while (changed) {
    changed = false;
    for (const mod of [...resolved]) {
      for (const dep of MODULE_DEPENDENCIES[mod] || []) {
        if (!resolved.has(dep)) {
          resolved.add(dep);
          autoAdded.push(dep);
          changed = true;
        }
      }
    }
  }
  return {
    resolvedModules: [...resolved],
    autoAddedModules: autoAdded,
    warnings: autoAdded.map((dep) => `MODULE_DEPENDENCY_AUTO_ADDED:${dep}`),
  };
}

/**
 * Seleciona as entradas do manifesto de distribuição pertencentes aos módulos ativos.
 *
 * @param {object} manifest Manifesto de distribuição carregado.
 * @param {string[]} modules Lista de módulos resolvidos.
 * @returns {Array<{ srcRel: string, destRel: string, module: string, ownership: string, sha256: string }>} Entradas filtradas e normalizadas.
 */
export function selectModuleEntries(manifest, modules) {
  const modSet = new Set(modules);
  const entries = [];
  for (const entry of manifest.files || []) {
    if (!modSet.has(entry.module)) continue;
    if (LEGACY_EXAMPLE_SKIP.has(entry.path)) continue;
    const destRel = entry.targetPath || entry.path;
    entries.push({
      srcRel: entry.path,
      destRel,
      module: entry.module,
      ownership: entry.ownership || 'managed',
      sha256: entry.sha256,
    });
  }
  return entries;
}
