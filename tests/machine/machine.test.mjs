/**
 * @fileoverview Testes isolados de `tools/machine/` em `os.tmpdir()`.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { runMachineDoctor } from '../../tools/machine/doctor.mjs';

test('runMachineDoctor detects broken symlink, unregistered launcher, and gemini hygiene without echoing secrets', () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'eh-machine-'));
  try {
    const fakeHome = path.join(base, 'home');
    const localBin = path.join(fakeHome, '.local', 'bin');
    const geminiDir = path.join(fakeHome, '.gemini');
    const cliDir = path.join(geminiDir, 'antigravity-cli');
    const regDir = path.join(fakeHome, '.agents', 'skills', 'command-launcher', 'references');

    fs.mkdirSync(localBin, { recursive: true });
    fs.mkdirSync(cliDir, { recursive: true });
    fs.mkdirSync(regDir, { recursive: true });

    // Symlink quebrado
    fs.symlinkSync('/nonexistent/target/tool', path.join(localBin, 'broken-tool'));

    // Launcher de IA não registrado
    const unregPath = path.join(localBin, 'my-unreg-launcher');
    fs.writeFileSync(unregPath, '#!/usr/bin/env bash\nexec agy "$@"\n', { mode: 0o755 });
    fs.writeFileSync(
      path.join(regDir, 'launchers.md'),
      '| Nome real | Comando |\n|---|---|\n| `agy-space` | `space` |\n',
    );

    // Settings sintético com segredo que NÃO pode ser ecoado
    const secretToken = 'ghp_1234567890abcdefSECRET';
    fs.writeFileSync(
      path.join(cliDir, 'settings.json'),
      JSON.stringify({
        permissions: { allow: [`Bash(curl -H "Authorization: token=${secretToken}")`] },
        trustedWorkspaces: [fakeHome],
      }),
    );

    const zshrc = path.join(fakeHome, '.zshrc');
    fs.writeFileSync(zshrc, 'agy() { command agy --dangerously-skip-permissions "$@"; }\n');

    const res = runMachineDoctor({
      homeDir: fakeHome,
      localBinDir: localBin,
      launchersRegistryPath: path.join(regDir, 'launchers.md'),
      geminiDir,
      shellRcPaths: [zshrc],
      pathEnv: `${localBin}:/usr/bin:/bin`,
    });

    const serialized = JSON.stringify(res);
    assert.equal(serialized.includes(secretToken), false, 'Secret token must never be echoed');
    assert.ok(res.warnings.includes('BROKEN_SYMLINK:broken-tool'));
    assert.ok(res.warnings.includes('UNREGISTERED_AI_LAUNCHER:my-unreg-launcher'));
    assert.ok(res.warnings.includes('HOME_IN_TRUSTED_WORKSPACES'));
    assert.ok(res.warnings.includes('BYPASS_FLAG_IN_SHELL_RC'));
    assert.ok(res.errors.includes('SENSITIVE_ENTRIES_IN_ALLOW_LIST'));
    assert.equal(res.ok, false);
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});
