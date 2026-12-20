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
  'scripts/history/on-stop.mjs',
  'scripts/history/init.mjs',
  'scripts/verify-config.mjs',
  'scripts/verify-integration.mjs',
  'tools/execution-history/config.mjs',
  'tools/execution-history/pipeline.mjs',
];

const FORBIDDEN_PATHS = [
  'bin/eh-inspect.mjs',
  'records',
  'locks',
  'registry.json',
  'specs',
  'plans',
  '.agents/execution-history',
  '.agents/agents',
  'docs/HOMOLOGATION.md',
  'scripts/verify-harness.mjs',
];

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
