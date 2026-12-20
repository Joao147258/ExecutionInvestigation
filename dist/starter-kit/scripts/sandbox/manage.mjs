#!/usr/bin/env node
/**
 * @fileoverview Gerenciador CLI de Docker Sandboxes (`scripts/sandbox/manage.mjs`).
 */

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getArgValue } from '../../tools/platform/index.mjs';
import {
  listSandboxProfiles,
  planSandbox,
  probeSandboxHost,
  verifySandboxConfigs,
} from '../../tools/sandbox/index.mjs';

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const sub = args[0] && !args[0].startsWith('--') ? args[0] : 'diagnose';
  const target = getArgValue(args, '--target') || process.cwd();
  const profile = getArgValue(args, '--profile') || 'essential';
  const clone = args.includes('--clone');

  let res;
  if (sub === 'diagnose') res = probeSandboxHost();
  else if (sub === 'profiles') res = listSandboxProfiles({ target });
  else if (sub === 'plan') res = planSandbox({ target, profile, clone });
  else if (sub === 'verify') res = verifySandboxConfigs({ target });
  else res = { ok: false, status: 'BLOCKED', errors: [`UNKNOWN_SANDBOX_SUBCOMMAND:${sub}`] };

  process.stdout.write(`${JSON.stringify(res, null, 2)}\n`);
  process.exitCode = res.ok ? 0 : (res.status === 'BLOCKED' ? 2 : 1);
}
