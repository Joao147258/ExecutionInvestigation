/**
 * @fileoverview Diagnóstico somente leitura de um projeto (`tools/projects/doctor.mjs`).
 */

import fs from 'node:fs';
import path from 'node:path';
import { verifyBoundaries } from '../../scripts/verify-boundaries.mjs';
import { verifyConfig } from '../../scripts/verify-config.mjs';
import { verifyPortability } from '../../scripts/verify-portability.mjs';
import { readProjectCatalog } from './catalog.mjs';
import { inspectGitState } from './worktree.mjs';

export function runProjectDoctor({ target, catalogPath = null }) {
  const resolved = path.resolve(target);
  if (!fs.existsSync(resolved)) {
    return {
      ok: false,
      status: 'BLOCKED',
      command: 'projects doctor',
      data: { target: resolved },
      warnings: [],
      errors: ['TARGET_NOT_FOUND'],
    };
  }

  const catalog = readProjectCatalog(catalogPath);
  const catalogEntry = catalog.projects.find((p) => path.resolve(p.path) === resolved);
  const lifecycleStatus = catalogEntry?.status || 'active';

  if (lifecycleStatus === 'paused' || lifecycleStatus === 'archived') {
    return {
      ok: true,
      status: 'PASS',
      command: 'projects doctor',
      data: {
        target: resolved,
        lifecycleStatus,
        skippedChecks: true,
      },
      warnings: [`PROJECT_${lifecycleStatus.toUpperCase()}`],
      errors: [],
    };
  }

  const git = inspectGitState(resolved);
  const configCheck = verifyConfig({ target: resolved });
  const portabilityCheck = verifyPortability({ target: resolved });
  const boundariesCheck = verifyBoundaries({ target: resolved });

  const warnings = [];
  const errors = [];

  if (!git.isGit) warnings.push('NOT_A_GIT_REPOSITORY');
  else if (!git.hasCommits) warnings.push('GIT_REPO_WITHOUT_COMMITS');
  if (!fs.existsSync(path.join(resolved, 'AGENTS.md'))) warnings.push('AGENTS_MD_MISSING');

  if (!configCheck.ok) errors.push(...(configCheck.errors || ['CONFIG_CHECK_FAILED']));
  if (!portabilityCheck.ok) errors.push('PORTABILITY_VIOLATIONS_FOUND');
  if (!boundariesCheck.ok) errors.push('FMA_BOUNDARY_VIOLATIONS_FOUND');

  const ok = errors.length === 0;
  return {
    ok,
    status: ok ? 'PASS' : 'FAIL',
    command: 'projects doctor',
    data: {
      target: resolved,
      lifecycleStatus,
      git,
      checks: {
        config: configCheck,
        portability: portabilityCheck,
        boundaries: boundariesCheck,
      },
    },
    warnings,
    errors,
  };
}
