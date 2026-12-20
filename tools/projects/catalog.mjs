/**
 * @fileoverview Catálogo local de projetos em `~/.config/dev-base/projects.json` (`catalog.mjs`).
 *
 * Preserva `status: "active" | "paused" | "archived"` definidos pelo usuário entre scans.
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export function resolveCatalogPath(explicitPath) {
  if (explicitPath) return path.resolve(explicitPath);
  const xdgConfig = process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config');
  return path.join(xdgConfig, 'dev-base', 'projects.json');
}

export function readProjectCatalog(explicitPath) {
  const catalogPath = resolveCatalogPath(explicitPath);
  if (!fs.existsSync(catalogPath)) {
    return { schemaVersion: '1.0', updatedAt: null, projects: [] };
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(catalogPath, 'utf8'));
    if (!parsed || !Array.isArray(parsed.projects)) {
      return { schemaVersion: '1.0', updatedAt: null, projects: [] };
    }
    return parsed;
  } catch {
    return { schemaVersion: '1.0', updatedAt: null, projects: [] };
  }
}

export function saveProjectCatalog(scannedProjects, explicitPath) {
  const catalogPath = resolveCatalogPath(explicitPath);
  const existing = readProjectCatalog(catalogPath);
  const priorByPath = new Map(existing.projects.map((p) => [path.resolve(p.path), p]));

  const merged = scannedProjects.map((proj) => {
    const prev = priorByPath.get(path.resolve(proj.path));
    return {
      ...proj,
      status: prev?.status || 'active',
    };
  });

  // Mantém projetos arquivados/pausados que não vieram no scan atual se o usuário já os tinha
  const seenPaths = new Set(merged.map((p) => path.resolve(p.path)));
  for (const prev of existing.projects) {
    if (!seenPaths.has(path.resolve(prev.path))) {
      merged.push(prev);
    }
  }

  fs.mkdirSync(path.dirname(catalogPath), { recursive: true, mode: 0o700 });
  const payload = {
    schemaVersion: '1.0',
    updatedAt: new Date().toISOString(),
    projects: merged,
  };
  fs.writeFileSync(catalogPath, `${JSON.stringify(payload, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 });
  return { catalogPath, projectCount: merged.length, projects: merged };
}
