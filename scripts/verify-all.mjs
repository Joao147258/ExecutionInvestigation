#!/usr/bin/env node
/**
 * @fileoverview Orquestrador de verificações por entrega (`verify-all.mjs`).
 */

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { verifyBoundaries } from './verify-boundaries.mjs';
import { verifyConfig } from './verify-config.mjs';
import { verifyDistributions } from './verify-distributions.mjs';
import { verifyIntegration } from './verify-integration.mjs';
import { verifyPortability } from './verify-portability.mjs';
import { verifyTemplate } from './verify-template.mjs';

function getArgValue(args, flag) {
  const idx = args.indexOf(flag);
  if (idx === -1) return null;
  if (args[idx + 1] && !args[idx + 1].startsWith('--')) return args[idx + 1];
  return null;
}

function runTestSuite(cwd, pattern) {
  const dir = path.join(cwd, pattern);
  if (!fs.existsSync(dir)) {
    return { status: 'NOT_APPLICABLE', ok: true, reason: `DIR_NOT_FOUND:${pattern}` };
  }
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.test.mjs')).map((f) => path.join(dir, f));
  if (files.length === 0) {
    return { status: 'NOT_APPLICABLE', ok: true, reason: `NO_TESTS_IN:${pattern}` };
  }
  const res = spawnSync(process.execPath, ['--test', ...files], { cwd, encoding: 'utf8' });
  return {
    status: res.status === 0 ? 'PASS' : 'FAIL',
    ok: res.status === 0,
    exitCode: res.status,
  };
}

function main() {
  const args = process.argv.slice(2);
  const target = path.resolve(getArgValue(args, '--target') || process.cwd());
  const delivery = getArgValue(args, '--delivery') || 'all';
  const skipTests = args.includes('--skip-tests');

  const checks = {};

  if (['all', 'core', 'inspector', 'template', 'machine', 'projects', 'investigation'].includes(delivery)) {
    checks.config = verifyConfig({ target });
    checks.boundaries = verifyBoundaries({ target });
  }
  if (['all', 'inspector', 'template', 'machine', 'projects', 'investigation'].includes(delivery)) {
    checks.portability = verifyPortability({ target });
  }
  if (delivery === 'all' || delivery === 'template') {
    checks.distributions = verifyDistributions({ target });
    checks.template = verifyTemplate({ target: path.join(target, 'dist', 'starter-kit') });
  }
  if (delivery === 'consumer') {
    checks.config = verifyConfig({ target });
    checks.boundaries = verifyBoundaries({ target });
    checks.portability = verifyPortability({ target });
    if (fs.existsSync(path.join(target, 'execution-history.config.json'))) {
      checks.integration = verifyIntegration({ target });
    }
  }

  if (!skipTests && delivery !== 'consumer') {
    if (delivery === 'all' || delivery === 'core') {
      checks.testCore = runTestSuite(target, 'tests/core');
      checks.testConfig = runTestSuite(target, 'tests/config');
    }
    if (delivery === 'all' || delivery === 'inspector') {
      checks.testInspector = runTestSuite(target, 'tests/inspector');
    }
    if (delivery === 'all' || delivery === 'template') {
      checks.testIntegration = runTestSuite(target, 'tests/integration');
      checks.testDistribution = runTestSuite(target, 'tests/distribution');
      checks.testBoundaries = runTestSuite(target, 'tests/boundaries');
    }
    if (delivery === 'all' || delivery === 'machine') {
      checks.testMachine = runTestSuite(target, 'tests/machine');
    }
    if (delivery === 'all' || delivery === 'projects') {
      checks.testProjects = runTestSuite(target, 'tests/projects');
    }
    if (delivery === 'all' || delivery === 'investigation') {
      checks.testInvestigation = runTestSuite(target, 'tests/investigation');
    }
  }

  const statuses = Object.values(checks).map((c) => c.status);
  const hasFailOrBlocked = statuses.some((s) => s === 'FAIL' || s === 'BLOCKED');

  const report = {
    status: hasFailOrBlocked ? 'FAIL' : 'PASS',
    ok: !hasFailOrBlocked,
    delivery,
    target,
    checks,
  };

  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  process.exitCode = report.ok ? 0 : 1;
}

main();
