/**
 * @fileoverview Comparação estruturada entre instância de projeto no ambiente principal (host)
 * e instância experimental dentro de um laboratório (`tools/labs/comparison.mjs`).
 *
 * A correspondência usa identificadores explícitos (`projectId` / `repoId`), nunca apenas igualdade de nomes.
 */

/**
 * Compara metadados Git, validações e requisitos entre ambiente principal e laboratório.
 *
 * @param {{
 *   hostProject: { projectId?: string, id?: string, branch?: string, commit?: string, dirty?: boolean, modifiedFiles?: string[] },
 *   labProject: { projectId?: string, repoId?: string, id?: string, branch?: string, commit?: string, dirty?: boolean, modifiedFiles?: string[] },
 *   hostValidations?: Array<{ id: string, status?: string, ok?: boolean }>,
 *   labValidations?: Array<{ id: string, status?: string, ok?: boolean }>,
 *   hostRequirements?: { passed?: number, total?: number },
 *   labRequirements?: { passed?: number, total?: number }
 * }} options
 */
export function compareProjectEnvironments({
  hostProject,
  labProject,
  hostValidations = [],
  labValidations = [],
  hostRequirements = null,
  labRequirements = null,
}) {
  const hostId = hostProject?.projectId || hostProject?.id || null;
  const labId = labProject?.projectId || labProject?.repoId || labProject?.id || null;

  if (!hostId || !labId || hostId !== labId) {
    return {
      ok: false,
      matchedByExplicitId: false,
      reason: 'EXPLICIT_PROJECT_ID_MISMATCH',
      hostId,
      labId,
      regressions: [],
    };
  }

  const hostMap = new Map(hostValidations.map((v) => [v.id, v.status || (v.ok ? 'PASS' : 'FAIL')]));
  const labMap = new Map(labValidations.map((v) => [v.id, v.status || (v.ok ? 'PASS' : 'FAIL')]));
  const allCheckIds = [...new Set([...hostMap.keys(), ...labMap.keys()])];

  const validationDiff = [];
  const regressions = [];

  for (const id of allCheckIds) {
    const hStatus = hostMap.get(id) || 'NOT_RUN';
    const lStatus = labMap.get(id) || 'NOT_RUN';
    validationDiff.push({ id, host: hStatus, lab: lStatus, changed: hStatus !== lStatus });
    if (hStatus === 'PASS' && (lStatus === 'FAIL' || lStatus === 'ERROR' || lStatus === 'BLOCKED')) {
      regressions.push(`VALIDATION_REGRESSION:${id}:${hStatus}->${lStatus}`);
    }
  }

  if (
    hostRequirements &&
    labRequirements &&
    typeof hostRequirements.passed === 'number' &&
    typeof labRequirements.passed === 'number' &&
    labRequirements.passed < hostRequirements.passed
  ) {
    regressions.push(`REQUIREMENTS_REGRESSION:${hostRequirements.passed}->${labRequirements.passed}`);
  }

  return {
    ok: true,
    matchedByExplicitId: true,
    projectId: hostId,
    git: {
      hostBranch: hostProject.branch || null,
      labBranch: labProject.branch || null,
      hostCommit: hostProject.commit || null,
      labCommit: labProject.commit || null,
      commitDiverged: Boolean(hostProject.commit && labProject.commit && hostProject.commit !== labProject.commit),
      hostDirty: Boolean(hostProject.dirty),
      labDirty: Boolean(labProject.dirty),
      labModifiedFiles: Array.isArray(labProject.modifiedFiles) ? labProject.modifiedFiles : [],
    },
    validationDiff,
    regressions,
    hasRegressions: regressions.length > 0,
  };
}
