/**
 * @fileoverview Consolidador `machine doctor` (`tools/machine/doctor.mjs`).
 */

import { auditGeminiHygiene } from './gemini-hygiene.mjs';
import { collectMachineInventory } from './inventory.mjs';
import { auditLocalBin } from './local-bin.mjs';

export function runMachineDoctor(options = {}) {
  const inventory = collectMachineInventory(options);
  const localBin = auditLocalBin(options);
  const geminiHygiene = auditGeminiHygiene(options);

  const warnings = [];
  const errors = [];

  if (!inventory.localBinInPath) {
    warnings.push('LOCAL_BIN_NOT_IN_PATH');
  }
  if (!inventory.runtimes.sbx.present) {
    warnings.push('SBX_NOT_INSTALLED');
  }

  for (const b of localBin.brokenSymlinks) {
    warnings.push(`BROKEN_SYMLINK:${b.name}`);
  }
  for (const s of localBin.nonExecutableScripts) {
    warnings.push(`SCRIPT_NOT_EXECUTABLE:${s}`);
  }
  for (const syn of localBin.syntaxErrors) {
    errors.push(`BASH_SYNTAX_ERROR:${syn.name}`);
  }
  for (const unreg of localBin.unregisteredLaunchers) {
    warnings.push(`UNREGISTERED_AI_LAUNCHER:${unreg}`);
  }

  for (const f of geminiHygiene.findings) {
    if (f.severity === 'error') errors.push(f.id);
    else if (f.severity === 'warn') warnings.push(f.id);
  }

  const ok = errors.length === 0;
  return {
    ok,
    status: ok ? 'PASS' : 'FAIL',
    command: 'machine doctor',
    data: {
      inventory,
      localBin,
      geminiHygiene,
    },
    warnings,
    errors,
  };
}
