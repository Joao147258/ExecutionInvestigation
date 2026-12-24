/**
 * @fileoverview Adaptador da Engineering UI para o Docker Desktop Extension SDK (`v0.3.0`).
 *
 * Isola todas as referências a `window.ddClient.extension.host.cli` e codificação Base64,
 * permitindo que a `engineering-ui` permaneça 100% agnóstica ao ambiente hospedeiro.
 */

import { CONTRACT_VERSION } from '../../engineering-ui/index.mjs';

function toBase64Utf8(str) {
  const bytes = new TextEncoder().encode(str);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 1) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin);
}

/**
 * Cria o adaptador para Docker Desktop Extension SDK.
 *
 * @param {{ ddClient?: any, clientContractVersion?: string }} [options]
 * @returns {import('../../engineering-ui/index.mjs').EngineeringAdapter}
 */
export function createDockerDesktopAdapter(options = {}) {
  const clientContractVersion = options.clientContractVersion || CONTRACT_VERSION;

  async function invoke(action, params = {}, invokeOpts = {}) {
    const ddClient = options.ddClient ?? (typeof window !== 'undefined' ? window.ddClient : null);
    if (!ddClient?.extension?.host?.cli) {
      return {
        ok: false,
        unavailable: true,
        schemaVersion: clientContractVersion,
        contractVersion: clientContractVersion,
        error: 'Docker Desktop Extension SDK (window.ddClient) não disponível fora do Docker Desktop.',
      };
    }

    const payloadB64 = toBase64Utf8(
      JSON.stringify({
        action,
        params,
        confirmed: Boolean(invokeOpts.confirmed),
        clientContractVersion,
      }),
    );

    try {
      const res = await ddClient.extension.host.cli.exec('ie-labs-bridge.sh', ['--b64', payloadB64]);
      if (typeof res?.parseJsonObject === 'function') {
        try {
          const parsed = res.parseJsonObject();
          if (parsed && typeof parsed === 'object') return parsed;
        } catch {
          // fallback para stdout
        }
      }
      if (typeof res?.stdout === 'string' && res.stdout.trim()) {
        return JSON.parse(res.stdout);
      }
      return { ok: false, error: res?.stderr || `EMPTY_STDOUT (${action})` };
    } catch (execErr) {
      if (execErr && typeof execErr.stdout === 'string' && execErr.stdout.trim()) {
        try {
          return JSON.parse(execErr.stdout);
        } catch {
          // fallback abaixo
        }
      }
      const errMsg =
        execErr?.stderr ||
        execErr?.message ||
        (typeof execErr === 'object' ? JSON.stringify(execErr) : String(execErr));
      return { ok: false, error: errMsg || `HOST_CLI_EXEC_FAILED (${action})` };
    }
  }

  return {
    id: 'docker-desktop',
    environment: 'host-bridge',
    clientContractVersion,
    invoke,
  };
}
