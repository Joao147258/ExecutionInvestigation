/**
 * @fileoverview Interface pública da feature `tools/sandbox/`.
 */

export { createMockSbxBackend, createSbxBackend } from './backend.mjs';
export { checkDaemonStatus, getDaemonLogs, startDaemonDetached, stopDaemonIfOwned, supportsDaemonDetach } from './daemon.mjs';
export { listSandboxProfiles, planSandbox, verifySandboxConfigs } from './manager.mjs';
export { classifySbxError, diagnoseSandboxHost, formatSandboxDoctorHuman, probeSandboxHost } from './probe.mjs';
export { resolveSbxExecutable } from './resolver.mjs';
