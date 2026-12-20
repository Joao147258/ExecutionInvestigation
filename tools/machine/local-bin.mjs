/**
 * @fileoverview Auditoria somente leitura de `~/.local/bin` e registro de launchers (`local-bin.mjs`).
 */

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

function parseRegisteredLaunchers(registryPath) {
  if (!registryPath || !fs.existsSync(registryPath)) {
    return { present: false, names: new Set(), commands: new Set() };
  }
  const raw = fs.readFileSync(registryPath, 'utf8');
  const names = new Set();
  const commands = new Set();
  for (const line of raw.split(/\r?\n/)) {
    if (!line.startsWith('|')) continue;
    const cols = line.split('|').map((c) => c.trim());
    if (cols.length < 4) continue;
    const realName = cols[1].replace(/`/g, '');
    const cmdName = cols[2].replace(/`/g, '');
    if (realName && realName !== 'Nome real' && !realName.startsWith('---')) {
      names.add(realName);
    }
    if (cmdName && cmdName !== 'Comando' && !cmdName.startsWith('---')) {
      commands.add(cmdName);
    }
  }
  return { present: true, names, commands };
}

function isAiLauncherScript(filePath) {
  try {
    const content = fs.readFileSync(filePath, 'utf8');
    return /\b(?:exec\s+)?(?:agy|antigravity|mimo|mimocode|opencode)\b/.test(content);
  } catch {
    return false;
  }
}

export function auditLocalBin(options = {}) {
  const home = options.homeDir || os.homedir();
  const localBinDir = options.localBinDir || path.join(home, '.local', 'bin');
  const registryPath =
    options.launchersRegistryPath !== undefined
      ? options.launchersRegistryPath
      : path.join(home, '.agents', 'skills', 'command-launcher', 'references', 'launchers.md');

  if (!fs.existsSync(localBinDir)) {
    return {
      exists: false,
      localBinDir,
      brokenSymlinks: [],
      nonExecutableScripts: [],
      syntaxErrors: [],
      unregisteredLaunchers: [],
      totalEntries: 0,
    };
  }

  const registry = parseRegisteredLaunchers(registryPath);
  const brokenSymlinks = [];
  const nonExecutableScripts = [];
  const syntaxErrors = [];
  const unregisteredLaunchers = [];
  const entries = fs.readdirSync(localBinDir).sort();

  for (const name of entries) {
    const full = path.join(localBinDir, name);
    let lst;
    try {
      lst = fs.lstatSync(full);
    } catch {
      continue;
    }

    if (lst.isSymbolicLink()) {
      const target = fs.readlinkSync(full);
      if (!fs.existsSync(full)) {
        brokenSymlinks.push({ name, target });
      }
      continue;
    }

    if (!lst.isFile()) continue;

    // Verifica se é script shell por shebang
    let firstLine = '';
    try {
      const fd = fs.openSync(full, 'r');
      const buf = Buffer.alloc(128);
      const bytes = fs.readSync(fd, buf, 0, 128, 0);
      fs.closeSync(fd);
      firstLine = buf.subarray(0, bytes).toString('utf8').split(/\r?\n/)[0] || '';
    } catch {
      continue;
    }

    const isBash = /^#!.*\b(bash|sh)\b/.test(firstLine);
    if (!isBash) continue;

    const isExec = (lst.mode & 0o111) !== 0;
    if (!isExec) {
      nonExecutableScripts.push(name);
    }

    const syn = spawnSync('bash', ['-n', full], { encoding: 'utf8', timeout: 3000 });
    if (syn.status !== 0) {
      syntaxErrors.push({ name, error: (syn.stderr || '').trim() });
    }

    if (registry.present && isAiLauncherScript(full)) {
      if (!registry.names.has(name) && !registry.commands.has(name)) {
        unregisteredLaunchers.push(name);
      }
    }
  }

  return {
    exists: true,
    localBinDir,
    registryChecked: registry.present,
    totalEntries: entries.length,
    brokenSymlinks,
    nonExecutableScripts,
    syntaxErrors,
    unregisteredLaunchers,
  };
}
