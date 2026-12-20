/**
 * @fileoverview Inventário somente leitura do ambiente Linux (`tools/machine/inventory.mjs`).
 */

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

function probeCommand(cmd, args = ['--version']) {
  const res = spawnSync(cmd, args, { encoding: 'utf8', timeout: 3000 });
  if (res.error) {
    return {
      present: false,
      version: null,
      error: res.error.code || res.error.message,
    };
  }
  const raw = `${res.stdout || ''}\n${res.stderr || ''}`.trim().split(/\r?\n/)[0] || '';
  return {
    present: res.status === 0,
    version: raw || null,
    exitCode: res.status,
  };
}

export function collectMachineInventory(options = {}) {
  const home = options.homeDir || os.homedir();
  const pathEnv = options.pathEnv ?? process.env.PATH ?? '';
  const pathEntries = pathEnv.split(path.delimiter).filter(Boolean);

  const runtimes = {
    node: { present: true, version: process.version },
    git: probeCommand('git', ['--version']),
    docker: probeCommand('docker', ['--version']),
    sbx: probeCommand('sbx', ['--version']),
    pnpm: probeCommand('pnpm', ['--version']),
    python3: probeCommand('python3', ['--version']),
    rustc: probeCommand('rustc', ['--version']),
    agy: probeCommand('agy', ['--version']),
  };

  const skillRoots = [
    path.join(home, '.gemini', 'config', 'skills'),
    path.join(home, '.gemini', 'skills'),
    path.join(home, '.agents', 'skills'),
  ].map((dir) => ({
    path: dir,
    exists: fs.existsSync(dir),
  }));

  return {
    os: {
      platform: os.platform(),
      release: os.release(),
      arch: os.arch(),
    },
    runtimes,
    pathEntriesCount: pathEntries.length,
    localBinInPath: pathEntries.includes(path.join(home, '.local', 'bin')),
    skillRoots,
  };
}
