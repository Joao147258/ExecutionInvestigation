/**
 * @fileoverview Contratos de runtime, identidade federada e máquina de estados multidimensional.
 *
 * Responsabilidade:
 * Validar payloads de entrada do provedor, confinar caminhos e symlinks, confirmar
 * associação canônica ao projeto (EA01/EA03) e manter dimensões de estado independentes (EA06/EA07).
 *
 * Fundamento:
 * Texto de transcript ou nome de pasta nunca comprovam pertencimento a um projeto.
 * Da mesma forma, conclusão de exportação não equivale a conclusão de tarefas nem
 * a homologação humana.
 *
 * Invariantes:
 * - Identificadores com travessia (`..`), bytes nulos ou separadores são rejeitados (`INVALID`).
 * - Symlinks que escapam do workspace ou das raízes autorizadas são bloqueados (`INVALID`).
 * - `externalGovernance` nunca é promovido automaticamente a partir de `verification = PASS`.
 *
 * @see ../../specs/IDENTITY-AND-DISCOVERY.md
 * @see ../../specs/STATES.md
 */

import fs from 'node:fs';
import path from 'node:path';
import { canonicalProjectId } from '../config.mjs';

const SESSION_ID_RE = /^[a-zA-Z0-9._-]{1,128}$/;

export const VALID_STATES = new Set([
  'COMPLETED',
  'PARTIAL',
  'FAILED',
  'BLOCKED',
  'PENDING',
  'UNKNOWN',
  'UNCHANGED',
  'PRESERVED_PREVIOUS',
  'NOT_RUN',
  'NOT_APPLICABLE',
  'RUNNING',
  'WRITTEN',
  'VALID',
  'ABSENT',
  'SYNCED',
  'STALE',
  'PASS',
  'FAIL',
  'COMPLETE',
]);

/**
 * @typedef {'CONFIRMED'|'AMBIGUOUS'|'UNASSOCIATED'|'INVALID'} IdentityStatus
 *
 * @typedef {object} IdentityResult
 * @property {IdentityStatus} status Classificação canônica da associação ao projeto.
 * @property {string|null} projectId Identificador curto derivado da raiz canônica.
 * @property {string|null} [projectHash] Hash SHA-256 integral da raiz canônica.
 * @property {string|null} [projectIdentifier] Identificador lógico estável (`execution-history`).
 * @property {string|null} [directoryKey] Chave de diretório (`ExecutionHistory`).
 * @property {string|null} canonicalWorkspaceRoot Caminho real resolvido do projeto.
 * @property {string|null} conversationId Identificador da sessão/conversa validada.
 * @property {string|null} transcriptPath Caminho real confinado do transcript, quando informado.
 * @property {string[]} evidence Evidências estruturais que sustentam a associação.
 * @property {string[]} limitations Limitações e motivos de bloqueio observados.
 */

/**
 * Verifica se `targetPath` permanece estritamente confinado dentro de `parentDir`.
 *
 * @param {string} targetPath Caminho já normalizado ou real.
 * @param {string} parentDir Diretório base confinado.
 * @returns {boolean}
 */
export function isInsideDir(targetPath, parentDir) {
  const rel = path.relative(parentDir, targetPath);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

/**
 * Resolve `realpathSync` de forma segura, retornando erro estruturado em vez de lançar exceção.
 *
 * @param {string} targetPath Caminho a resolver.
 * @returns {{ real: string|null, error: string|null }}
 */
export function safeRealpath(targetPath) {
  try {
    return { real: fs.realpathSync(targetPath), code: null, error: null, status: 'OK' };
  } catch (err) {
    const code = err?.code || null;
    const status = code === 'ENOENT' || code === 'ENOTDIR'
      ? 'NOT_FOUND'
      : code === 'EACCES' || code === 'EPERM'
        ? 'ACCESS_DENIED'
        : 'RESOLUTION_ERROR';
    return { real: null, code, error: err.message, status };
  }
}

/**
 * Valida identificador de sessão/conversa contra caracteres perigosos, null bytes e travessia.
 *
 * @param {unknown} rawId Identificador bruto.
 * @returns {{ valid: boolean, id: string|null, error: string|null }}
 */
export function validateSessionId(rawId) {
  if (typeof rawId !== 'string') {
    return { valid: false, id: null, error: 'SESSION_ID_NOT_STRING' };
  }
  if (rawId.includes('\0')) {
    return { valid: false, id: null, error: 'SESSION_ID_NULL_BYTE' };
  }
  const trimmed = rawId.trim();
  if (!trimmed || trimmed.includes('..') || trimmed.includes('/') || trimmed.includes('\\')) {
    return { valid: false, id: null, error: 'INVALID_SESSION_ID_PATH_CHARS' };
  }
  if (!SESSION_ID_RE.test(trimmed)) {
    return { valid: false, id: null, error: 'INVALID_SESSION_ID_FORMAT' };
  }
  return { valid: true, id: trimmed, error: null };
}

/**
 * Valida o payload recebido pelo hook `Stop` do Antigravity CLI.
 *
 * @param {unknown} payload Objeto JSON recebido via `stdin`.
 * @returns {{ valid: boolean, errors: string[] }}
 */
export function validateStopHookPayload(payload) {
  const errors = [];
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return { valid: false, errors: ['PAYLOAD_NOT_OBJECT'] };
  }

  const idCheck = validateSessionId(payload.conversationId);
  if (!idCheck.valid) {
    errors.push(idCheck.error);
  }

  const hasWorkspacePaths = Array.isArray(payload.workspacePaths) && payload.workspacePaths.length > 0;
  const hasCwd = typeof payload.cwd === 'string' && payload.cwd.trim().length > 0;
  if (!hasWorkspacePaths && !hasCwd) {
    errors.push('MISSING_WORKSPACE_CONTEXT');
  }
  if (payload.transcriptPath !== undefined && typeof payload.transcriptPath !== 'string') {
    errors.push('INVALID_TRANSCRIPT_PATH_TYPE');
  }
  if (payload.rootConversationId !== undefined && payload.rootConversationId !== null) {
    const rootCheck = validateSessionId(payload.rootConversationId);
    if (!rootCheck.valid) {
      errors.push(`INVALID_ROOT_CONVERSATION_ID:${rootCheck.error}`);
    }
  }
  return { valid: errors.length === 0, errors };
}

/**
 * Resolve e confina a identidade do projeto e da conversa (EA01/EA03).
 *
 * Decisão arquitetural:
 * Quando `payload.transcriptPath` está ausente (ex.: recuperação direcionada por ID),
 * a associação de workspace continua sendo exigida e o `transcriptPath` é resolvido
 * posteriormente pelo adaptador confinado às raízes autorizadas.
 *
 * @param {{ payload: any, config: import('../config.mjs').BootstrapConfig, requireTranscriptPath?: boolean }} params
 * @returns {IdentityResult}
 */
export function resolveIdentity({ payload, config, requireTranscriptPath = true, allowUnreachableWorkspace = false }) {
  const limitations = [];
  const evidence = [];

  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return {
      status: 'INVALID',
      projectId: null,
      canonicalWorkspaceRoot: null,
      conversationId: null,
      transcriptPath: null,
      evidence,
      limitations: ['MISSING_PAYLOAD'],
    };
  }

  const idCheck = validateSessionId(payload.conversationId);
  if (!idCheck.valid || !idCheck.id) {
    return {
      status: 'INVALID',
      projectId: null,
      canonicalWorkspaceRoot: null,
      conversationId: typeof payload.conversationId === 'string' ? payload.conversationId : null,
      transcriptPath: null,
      evidence,
      limitations: [idCheck.error || 'INVALID_CONVERSATION_ID'],
    };
  }
  const conversationId = idCheck.id;

  const expectedReal = safeRealpath(config.expectedWorkspaceRoot);
  if (!expectedReal.real && !allowUnreachableWorkspace) {
    return {
      status: 'INVALID',
      projectId: null,
      canonicalWorkspaceRoot: null,
      conversationId,
      transcriptPath: null,
      evidence,
      limitations: ['EXPECTED_WORKSPACE_UNREACHABLE'],
    };
  }
  const workspaceReachable = Boolean(expectedReal.real);
  const realExpected = expectedReal.real || path.resolve(config.expectedWorkspaceRoot);
  const { projectId, fullHash } = canonicalProjectId(realExpected);
  if (!workspaceReachable) {
    limitations.push(`WORKSPACE_UNREACHABLE:${expectedReal.status}`);
  }

  const declaredPaths = [];
  if (Array.isArray(payload.workspacePaths)) {
    for (const wp of payload.workspacePaths) {
      if (typeof wp === 'string' && wp.trim()) {
        if (wp.includes('\0')) {
          return {
            status: 'INVALID',
            projectId,
            projectHash: fullHash,
            projectIdentifier: config.projectIdentifier,
            directoryKey: config.directoryKey,
            canonicalWorkspaceRoot: realExpected,
            conversationId,
            transcriptPath: null,
            evidence,
            limitations: ['WORKSPACE_PATH_NULL_BYTE'],
          };
        }
        declaredPaths.push(wp.trim());
      }
    }
  }
  if (typeof payload.cwd === 'string' && payload.cwd.trim()) {
    declaredPaths.push(payload.cwd.trim());
  }

  if (declaredPaths.length === 0) {
    return {
      status: 'UNASSOCIATED',
      projectId,
      projectHash: fullHash,
      projectIdentifier: config.projectIdentifier,
      directoryKey: config.directoryKey,
      canonicalWorkspaceRoot: realExpected,
      conversationId,
      transcriptPath: null,
      evidence,
      limitations: ['NO_WORKSPACE_PATHS_DECLARED'],
    };
  }

  const distinctRealRoots = new Set();
  let matchedExpected = false;

  for (const rawPath of declaredPaths) {
    const resolvedInput = path.resolve(rawPath);
    if (!workspaceReachable) {
      if (resolvedInput === realExpected || isInsideDir(resolvedInput, realExpected)) {
        matchedExpected = true;
        distinctRealRoots.add(realExpected);
        evidence.push(`historical_textual_workspace_match:${realExpected}`);
      } else {
        distinctRealRoots.add(resolvedInput);
      }
      continue;
    }

    const rp = safeRealpath(resolvedInput);
    if (!rp.real) {
      limitations.push(`UNRESOLVABLE_WORKSPACE_PATH:${rawPath}`);
      continue;
    }

    // Bloqueia symlink declarado dentro do workspace que aponta para fora dele.
    if (isInsideDir(resolvedInput, realExpected) && !isInsideDir(rp.real, realExpected)) {
      return {
        status: 'INVALID',
        projectId,
        projectHash: fullHash,
        projectIdentifier: config.projectIdentifier,
        directoryKey: config.directoryKey,
        canonicalWorkspaceRoot: realExpected,
        conversationId,
        transcriptPath: null,
        evidence,
        limitations: ['EXTERNAL_SYMLINK_WORKSPACE_ESCAPE'],
      };
    }

    if (rp.real === realExpected || isInsideDir(rp.real, realExpected)) {
      matchedExpected = true;
      distinctRealRoots.add(realExpected);
      evidence.push(`canonical_workspace_match:${realExpected}`);
    } else {
      distinctRealRoots.add(rp.real);
    }
  }

  if (!matchedExpected) {
    return {
      status: 'UNASSOCIATED',
      projectId,
      projectHash: fullHash,
      projectIdentifier: config.projectIdentifier,
      directoryKey: config.directoryKey,
      canonicalWorkspaceRoot: realExpected,
      conversationId,
      transcriptPath: null,
      evidence,
      limitations: ['WORKSPACE_MISMATCH', ...limitations],
    };
  }

  if (distinctRealRoots.size > 1) {
    const allowedAdditional = Array.isArray(config.allowedAdditionalWorkspaces)
      ? config.allowedAdditionalWorkspaces
          .map((item) => safeRealpath(item).real || path.resolve(item))
          .filter(Boolean)
      : [];
    const allAdditionalAuthorized =
      allowedAdditional.length > 0 &&
      Array.from(distinctRealRoots).every(
        (root) =>
          root === realExpected ||
          allowedAdditional.some((allowed) => root === allowed || isInsideDir(root, allowed)),
      );

    if (allAdditionalAuthorized) {
      evidence.push(`authorized_additional_workspaces:${distinctRealRoots.size - 1}`);
    } else {
      return {
        status: 'AMBIGUOUS',
        projectId,
        projectHash: fullHash,
        projectIdentifier: config.projectIdentifier,
        directoryKey: config.directoryKey,
        canonicalWorkspaceRoot: realExpected,
        conversationId,
        transcriptPath: null,
        evidence,
        limitations: ['CONFLICTING_WORKSPACE_CLAIMS', ...limitations],
      };
    }
  }

  const rawTranscript = typeof payload.transcriptPath === 'string' ? payload.transcriptPath.trim() : '';
  if (!rawTranscript) {
    if (requireTranscriptPath) {
      return {
        status: 'INVALID',
        projectId,
        projectHash: fullHash,
        projectIdentifier: config.projectIdentifier,
        directoryKey: config.directoryKey,
        canonicalWorkspaceRoot: realExpected,
        conversationId,
        transcriptPath: null,
        evidence,
        limitations: ['MISSING_TRANSCRIPT_PATH'],
      };
    }
    return {
      status: 'CONFIRMED',
      projectId,
      projectHash: fullHash,
      projectIdentifier: config.projectIdentifier,
      directoryKey: config.directoryKey,
      canonicalWorkspaceRoot: realExpected,
      conversationId,
      transcriptPath: null,
      evidence,
      limitations,
    };
  }

  if (rawTranscript.includes('\0')) {
    return {
      status: 'INVALID',
      projectId,
      projectHash: fullHash,
      projectIdentifier: config.projectIdentifier,
      directoryKey: config.directoryKey,
      canonicalWorkspaceRoot: realExpected,
      conversationId,
      transcriptPath: null,
      evidence,
      limitations: ['TRANSCRIPT_NULL_BYTE'],
    };
  }

  const resolvedTranscript = safeRealpath(path.resolve(rawTranscript));
  if (!resolvedTranscript.real) {
    return {
      status: 'INVALID',
      projectId,
      projectHash: fullHash,
      projectIdentifier: config.projectIdentifier,
      directoryKey: config.directoryKey,
      canonicalWorkspaceRoot: realExpected,
      conversationId,
      transcriptPath: null,
      evidence,
      limitations: ['TRANSCRIPT_NOT_FOUND'],
    };
  }

  let stat;
  try {
    stat = fs.statSync(resolvedTranscript.real);
  } catch {
    return {
      status: 'INVALID',
      projectId,
      projectHash: fullHash,
      projectIdentifier: config.projectIdentifier,
      directoryKey: config.directoryKey,
      canonicalWorkspaceRoot: realExpected,
      conversationId,
      transcriptPath: null,
      evidence,
      limitations: ['TRANSCRIPT_STAT_FAILED'],
    };
  }

  if (!stat.isFile()) {
    return {
      status: 'INVALID',
      projectId,
      projectHash: fullHash,
      projectIdentifier: config.projectIdentifier,
      directoryKey: config.directoryKey,
      canonicalWorkspaceRoot: realExpected,
      conversationId,
      transcriptPath: null,
      evidence,
      limitations: ['TRANSCRIPT_NOT_REGULAR_FILE'],
    };
  }

  const allowedRoots = config.allowedSourceRoots || [];
  if (allowedRoots.length > 0) {
    const realAllowed = allowedRoots.map((r) => safeRealpath(r).real).filter(Boolean);
    const confined = realAllowed.some((root) => isInsideDir(resolvedTranscript.real, root));
    if (!confined) {
      return {
        status: 'INVALID',
        projectId,
        projectHash: fullHash,
        projectIdentifier: config.projectIdentifier,
        directoryKey: config.directoryKey,
        canonicalWorkspaceRoot: realExpected,
        conversationId,
        transcriptPath: null,
        evidence,
        limitations: ['TRANSCRIPT_OUTSIDE_ALLOWED_SOURCE_ROOTS'],
      };
    }
  }

  evidence.push(`transcript_confined:${resolvedTranscript.real}`);
  return {
    status: 'CONFIRMED',
    projectId,
    projectHash: fullHash,
    projectIdentifier: config.projectIdentifier,
    directoryKey: config.directoryKey,
    canonicalWorkspaceRoot: realExpected,
    conversationId,
    transcriptPath: resolvedTranscript.real,
    evidence,
    limitations,
  };
}

/**
 * Constrói a matriz multidimensional de estados sem colapsar dimensões independentes (EA06/EA07).
 *
 * @param {object} [input]
 */
export function computeStateDimensions(input = {}) {
  return {
    conversation: input.conversationState || 'UNKNOWN',
    turn: input.turnState || 'UNKNOWN',
    task: input.taskState || 'UNKNOWN',
    collection: input.collectionStatus || 'BLOCKED',
    processing: input.processingStatus || 'FAILED',
    exportAttempt: input.exportAttempt || 'FAILED',
    persistedVersion: input.persistedVersion || 'ABSENT',
    mirror: input.mirrorStatus || 'FAILED',
    registry: input.registryStatus || 'STALE',
    latest: input.latestStatus || 'STALE',
    externalVerification: {
      status: input.externalVerification?.status || 'NOT_RUN',
      scope: input.externalVerification?.scope ?? null,
      version: input.externalVerification?.version ?? null,
      proof: input.externalVerification?.proof ?? null,
    },
    externalGovernance: {
      status: input.externalGovernance?.status || 'UNKNOWN',
      scope: input.externalGovernance?.scope ?? null,
      version: input.externalGovernance?.version ?? null,
      proof: input.externalGovernance?.proof ?? null,
    },
  };
}

/**
 * Valida invariantes semânticas entre as dimensões de estado.
 *
 * @param {ReturnType<typeof computeStateDimensions>} states
 * @returns {{ valid: boolean, errors: string[] }}
 */
export function validateStateDimensions(states) {
  const errors = [];
  if (!states || typeof states !== 'object') {
    return { valid: false, errors: ['MISSING_STATES_OBJECT'] };
  }
  if (states.collection === 'BLOCKED' && states.exportAttempt === 'WRITTEN') {
    errors.push('INVARIANT_VIOLATION:collection=BLOCKED_cannot_yield_WRITTEN');
  }
  if (states.processing === 'FAILED' && states.exportAttempt === 'WRITTEN') {
    errors.push('INVARIANT_VIOLATION:processing=FAILED_cannot_yield_WRITTEN');
  }
  if (states.persistedVersion === 'ABSENT' && states.mirror === 'SYNCED') {
    errors.push('INVARIANT_VIOLATION:persistedVersion=ABSENT_cannot_yield_mirror=SYNCED');
  }
  if (
    states.externalGovernance?.status &&
    states.externalGovernance.status !== 'UNKNOWN' &&
    !states.externalGovernance.proof
  ) {
    errors.push('INVARIANT_VIOLATION:externalGovernance_non_UNKNOWN_requires_proof');
  }
  return { valid: errors.length === 0, errors };
}
