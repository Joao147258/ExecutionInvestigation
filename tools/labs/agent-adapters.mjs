/**
 * @fileoverview Contrato de adaptação de agentes para laboratórios isolados (`shell` e `antigravity`).
 *
 * Garante que o agente dentro da sandbox não herde automaticamente credenciais,
 * workspaces confiáveis, permissões globais, MCPs, flags de bypass, históricos ou
 * sessões existentes do host.
 */

import path from 'node:path';

export const FORBIDDEN_HOST_INHERITANCE = Object.freeze([
  'credentials',
  'trustedWorkspaces',
  'globalPermissions',
  'mcpConfig',
  'securityBypassFlags',
  'executionHistory',
  'existingSessions',
]);

function assertSafeWorkdir(workdir) {
  if (typeof workdir !== 'string' || !workdir.trim() || workdir.includes('\0')) {
    throw new Error('INVALID_AGENT_WORKDIR');
  }
  return workdir.trim();
}

const ADAPTERS = {
  shell: {
    name: 'shell',
    forbiddenInheritance: FORBIDDEN_HOST_INHERITANCE,
    checkCompatibility: ({ backendCapabilities = [] } = {}) => ({
      ok: true,
      agent: 'shell',
      compatible: true,
      requiresInstall: false,
      notes: backendCapabilities.includes('exec') ? [] : ['BACKEND_EXEC_REQUIRED'],
    }),
    planInstall: () => ({
      agent: 'shell',
      steps: [],
      required: false,
    }),
    buildInitSpec: ({ sandboxWorkspace = '/workspace' } = {}) => ({
      agent: 'shell',
      workdir: assertSafeWorkdir(sandboxWorkspace),
      env: { TERM: 'xterm-256color' },
    }),
    buildLabConfig: ({ labId }) => ({
      agent: 'shell',
      labId,
      inheritHostGlobals: false,
    }),
    checkAvailability: () => ['sh', '-c', 'command -v bash || command -v sh'],
    diagnoseAuth: () => ({ ok: true, required: false, status: 'NOT_APPLICABLE' }),
    buildInteractiveCmd: ({ workdir = '/workspace' } = {}) => [
      'sh',
      '-c',
      `cd "${assertSafeWorkdir(workdir)}" && exec "\${SHELL:-sh}"`,
    ],
    buildNonInteractiveCmd: ({ argv = ['true'], workdir = '/workspace' } = {}) => ({
      workdir: assertSafeWorkdir(workdir),
      argv: Array.isArray(argv) && argv.length > 0 ? argv : ['true'],
    }),
    buildOpenInProjectCmd: ({ projectSubdir, sandboxWorkspace = '/workspace' }) => {
      const target = path.posix.join(assertSafeWorkdir(sandboxWorkspace), projectSubdir || '');
      return ['sh', '-c', `cd "${target}" && exec "\${SHELL:-sh}"`];
    },
  },

  antigravity: {
    name: 'antigravity',
    forbiddenInheritance: FORBIDDEN_HOST_INHERITANCE,
    checkCompatibility: ({ osPlatform = 'linux', arch = 'x64' } = {}) => ({
      ok: osPlatform === 'linux',
      agent: 'antigravity',
      compatible: osPlatform === 'linux',
      arch,
      requiresInstall: true,
      notes: osPlatform === 'linux' ? [] : ['LINUX_SANDBOX_REQUIRED'],
    }),
    planInstall: ({ method = 'isolated-user-prefix' } = {}) => ({
      agent: 'antigravity',
      required: true,
      method,
      inheritHostGlobals: false,
      forbiddenInheritance: FORBIDDEN_HOST_INHERITANCE,
    }),
    buildInitSpec: ({ sandboxWorkspace = '/workspace', labConfigDir = '/workspace/.lab-agent' } = {}) => ({
      agent: 'antigravity',
      workdir: assertSafeWorkdir(sandboxWorkspace),
      isolatedConfigDir: labConfigDir,
      inheritHostGlobals: false,
      forbiddenInheritance: FORBIDDEN_HOST_INHERITANCE,
    }),
    buildLabConfig: ({ labId, openableProjects = [] }) => ({
      agent: 'antigravity',
      labId,
      inheritHostGlobals: false,
      isolatedHomeConfig: true,
      openableProjects,
      disabledHostInheritance: FORBIDDEN_HOST_INHERITANCE,
    }),
    checkAvailability: () => ['sh', '-c', 'command -v agy || echo AGY_NOT_INSTALLED'],
    diagnoseAuth: () => ({
      ok: true,
      required: true,
      isolatedFromHost: true,
      guidance: 'A autenticação do agy dentro da sandbox é independente do host e deve ser feita explicitamente apenas durante a homologação.',
    }),
    buildInteractiveCmd: ({ workdir = '/workspace', addDirs = [] } = {}) => {
      const args = ['agy'];
      for (const d of addDirs) {
        if (typeof d === 'string' && d.trim()) args.push('--add-dir', d.trim());
      }
      args.push(assertSafeWorkdir(workdir));
      return args;
    },
    buildNonInteractiveCmd: ({ prompt, workdir = '/workspace' } = {}) => ({
      workdir: assertSafeWorkdir(workdir),
      argv: ['agy', '-p', String(prompt || 'status')],
    }),
    buildOpenInProjectCmd: ({ projectSubdir, sandboxWorkspace = '/workspace', contextAddDir = null }) => {
      const target = path.posix.join(assertSafeWorkdir(sandboxWorkspace), projectSubdir || '');
      const args = ['agy'];
      if (contextAddDir) args.push('--add-dir', contextAddDir);
      args.push(target);
      return args;
    },
  },
};

/**
 * Retorna o adaptador de agente validado (`shell` ou `antigravity`).
 *
 * @param {string} agentName
 */
export function getAgentAdapter(agentName) {
  const key = String(agentName || '').trim().toLowerCase();
  const adapter = ADAPTERS[key];
  if (!adapter) {
    throw new Error(`UNSUPPORTED_AGENT_ADAPTER:${agentName}`);
  }
  return adapter;
}
