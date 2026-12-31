#!/usr/bin/env node
/**
 * @fileoverview Verificador estrutural e de fronteira do Projeto Modelo (`verify-template.mjs`).
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

function getArgValue(args, flag) {
  const idx = args.indexOf(flag);
  if (idx === -1) return null;
  if (args[idx + 1] && !args[idx + 1].startsWith('--')) return args[idx + 1];
  return null;
}

const REQUIRED_FILES = [
  'SETUP.md',
  'distribution-manifest.json',
  'execution-history.config.example.json',
  '.agents/hooks.example.json',
  'scripts/history/cli.mjs',
  'scripts/history/on-pre-invocation.mjs',
  'scripts/history/on-stop.mjs',
  'scripts/history/init.mjs',
  'scripts/verify-config.mjs',
  'scripts/verify-integration.mjs',
  'tools/execution-history/config.mjs',
  'tools/execution-history/pipeline.mjs',
  'tools/execution-history/storage/session-splits.mjs',
];

const FORBIDDEN_PATHS = [
  'bin/eh-inspect.mjs',
  'bin/ambiente-launcher.mjs',
  'scripts/ambiente-on-pre-invocation.mjs',
  'scripts/ambiente-on-stop.mjs',
  'tools/launcher',
  'records',
  'locks',
  'registry.json',
  'specs',
  'plans',
  '.agents/execution-history',
  '.agents/agents',
  'docs/HOMOLOGATION.md',
];

const LOCAL_MARKERS = /(?:tools\/launcher|ambiente-on-stop|records\/ambiente|launcher\.json|AMBIENTE_|EH_SESSION_SCOPE)/;

function scanDirectoryForLocalCoupling(dir, root, errors) {
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
  } catch (err) {
    errors.push(`READ_ERROR:${path.relative(root, dir) || '.'}:${err.message}`);
    return;
  }

  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    const rel = path.relative(root, full).split(path.sep).join('/');
    if (entry.isSymbolicLink()) {
      errors.push(`UNEXPECTED_SYMLINK:${rel}`);
      continue;
    }
    if (entry.isDirectory()) {
      scanDirectoryForLocalCoupling(full, root, errors);
      continue;
    }
    if (!entry.isFile()) continue;

    let content;
    try {
      content = fs.readFileSync(full, 'utf8');
    } catch (err) {
      errors.push(`READ_ERROR:${rel}:${err.message}`);
      continue;
    }
    if (LOCAL_MARKERS.test(content)) {
      errors.push(`LOCAL_COUPLING:${rel}`);
    }
  }
}

export function verifyTemplate({ target }) {
  const root = path.resolve(target);
  if (!fs.existsSync(root)) {
    return { status: 'BLOCKED', ok: false, target: root, errors: ['TEMPLATE_DIR_NOT_FOUND'] };
  }

  const errors = [];
  for (const rel of REQUIRED_FILES) {
    if (!fs.existsSync(path.join(root, rel))) {
      errors.push(`MISSING_REQUIRED_FILE:${rel}`);
    }
  }

  for (const rel of FORBIDDEN_PATHS) {
    if (fs.existsSync(path.join(root, rel))) {
      errors.push(`FORBIDDEN_PATH_PRESENT:${rel}`);
    }
  }

  const cliPath = path.join(root, 'scripts/history/cli.mjs');
  if (fs.existsSync(cliPath)) {
    const cliSrc = fs.readFileSync(cliPath, 'utf8');
    if (cliSrc.includes('listRegisteredWorkspaces') || /args\.includes\(['"]--list-workspaces['"]\)/.test(cliSrc)) {
      errors.push('GLOBAL_WORKSPACE_DISCOVERY_EXPOSED_IN_TEMPLATE_CLI');
    }
  }

  scanDirectoryForLocalCoupling(root, root, errors);

  return {
    status: errors.length === 0 ? 'PASS' : 'FAIL',
    ok: errors.length === 0,
    target: root,
    errors,
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const target = getArgValue(args, '--target') || path.join(process.cwd(), 'dist', 'starter-kit');
  const res = verifyTemplate({ target });
  process.stdout.write(`${JSON.stringify(res, null, 2)}\n`);
  process.exitCode = res.status === 'PASS' ? 0 : 1;
}
