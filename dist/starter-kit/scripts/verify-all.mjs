#!/usr/bin/env node
/**
 * @fileoverview Orquestrador de Quality Gates e verificações por perfil/entrega (`verify-all.mjs`).
 *
 * Perfis suportados (`--profile`):
 * - `fast`: verificações rápidas (configuração, arquitetura, código, portabilidade, segurança)
 * - `full`: verificação completa do projeto (todos os 12 gates + suítes de teste)
 * - `consumer`: homologação de projetos consumidores do Starter Kit
 * - `release`: validação obrigatória de distribuição e preparação para publicação
 *
 * Mantém retrocompatibilidade com `--delivery <all|core|inspector|template|machine|projects|investigation|consumer>`.
 */

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getArgValue } from '../tools/platform/index.mjs';
import { verifyCode } from './verify-code.mjs';
import { verifyConfig } from './verify-config.mjs';
import { verifyContainers } from './verify-containers.mjs';
import { verifyDocs } from './verify-docs.mjs';
import { verifyHarness } from './verify-harness.mjs';
import { verifyPortability } from './verify-portability.mjs';
import { verifySecurity } from './verify-security.mjs';
import { verifyVersioning } from './verify-versioning.mjs';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const VALID_PROFILES = new Set(['fast', 'full', 'consumer', 'release', 'sandbox']);
const VALID_DELIVERIES = new Set(['all', 'core', 'inspector', 'template', 'machine', 'projects', 'investigation', 'consumer']);

function discoverTestSuites(cwd) {
  const testsRoot = path.join(cwd, 'tests');
  if (!fs.existsSync(testsRoot)) return [];
  const suites = [];
  for (const name of fs.readdirSync(testsRoot).sort()) {
    const full = path.join(testsRoot, name);
    if (!fs.statSync(full).isDirectory()) continue;
    const hasTests = fs.readdirSync(full).some((f) => f.endsWith('.test.mjs'));
    if (hasTests) suites.push({ key: `test_${name}`, dir: `tests/${name}` });
  }
  return suites;
}

function runTestSuite(cwd, pattern) {
  const dir = path.join(cwd, pattern);
  if (!fs.existsSync(dir)) {
    return { status: 'NOT_APPLICABLE', ok: true, reason: `DIR_NOT_FOUND:${pattern}` };
  }
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.test.mjs')).sort().map((f) => path.join(dir, f));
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

async function runOptionalLocalVerifier(filename, fnName, args, missingStatus = 'NOT_RUN') {
  const full = path.join(SCRIPT_DIR, filename);
  if (!fs.existsSync(full)) {
    return { status: missingStatus, ok: missingStatus === 'NOT_APPLICABLE', reason: `VERIFIER_NOT_FOUND:${filename}` };
  }
  let mod;
  if (filename === 'verify-boundaries.mjs') mod = await import('./verify-boundaries.mjs');
  else if (filename === 'verify-integration.mjs') mod = await import('./verify-integration.mjs');
  else if (filename === 'verify-distributions.mjs') mod = await import('./verify-distributions.mjs');
  else if (filename === 'verify-template.mjs') mod = await import('./verify-template.mjs');
  else if (filename === 'verify-publication.mjs') mod = await import('./verify-publication.mjs');
  else if (filename === 'verify-inline-docs.mjs') mod = await import('./verify-inline-docs.mjs');
  else if (filename === 'verify-skills.mjs') mod = await import('./verify-skills.mjs');
  else if (filename === 'verify-scripts.mjs') mod = await import('./verify-scripts.mjs');
  else if (filename === 'verify-workflows.mjs') mod = await import('./verify-workflows.mjs');
  else if (filename === 'verify-meta.mjs') mod = await import('./verify-meta.mjs');
  else return { status: 'NOT_RUN', ok: false, reason: `UNKNOWN_VERIFIER:${filename}` };
  return mod[fnName](args);
}

function summarizeGates(gates) {
  const counts = { PASS: 0, FAIL: 0, BLOCKED: 0, NOT_RUN: 0, NOT_APPLICABLE: 0 };
  for (const g of Object.values(gates)) {
    const s = g?.status || 'NOT_RUN';
    if (Object.hasOwn(counts, s)) counts[s] += 1;
  }
  return counts;
}

async function main() {
  const args = process.argv.slice(2);
  const target = path.resolve(getArgValue(args, '--target') || process.cwd());
  const profile = getArgValue(args, '--profile');
  const delivery = getArgValue(args, '--delivery') || (profile === 'consumer' ? 'consumer' : 'all');
  const skipTests = args.includes('--skip-tests');
  const requireSbx = args.includes('--require-sbx') || profile === 'sandbox';

  if (profile && !VALID_PROFILES.has(profile)) {
    process.stdout.write(`${JSON.stringify({
      status: 'BLOCKED',
      ok: false,
      target,
      errors: [`INVALID_PROFILE:${profile}`],
    }, null, 2)}\n`);
    process.exitCode = 2;
    return;
  }
  if (!VALID_DELIVERIES.has(delivery)) {
    process.stdout.write(`${JSON.stringify({
      status: 'BLOCKED',
      ok: false,
      target,
      errors: [`INVALID_DELIVERY:${delivery}`],
    }, null, 2)}\n`);
    process.exitCode = 2;
    return;
  }

  const effectiveProfile = profile || (delivery === 'consumer' ? 'consumer' : 'legacy');
  const checks = {};
  const gates = {};

  const runConfig = () => {
    checks.config = verifyConfig({ target });
    gates['QG-CFG'] = checks.config;
  };
  const runArch = async () => {
    checks.boundaries = await runOptionalLocalVerifier(
      'verify-boundaries.mjs',
      'verifyBoundaries',
      { target },
      effectiveProfile === 'consumer' ? 'NOT_APPLICABLE' : 'NOT_RUN',
    );
    gates['QG-ARCH'] = checks.boundaries;
  };
  const runCode = () => {
    checks.code = verifyCode({ target });
    gates['QG-CODE'] = checks.code;
  };
  const runPort = () => {
    checks.portability = verifyPortability({ target });
    gates['QG-PORT'] = checks.portability;
  };
  const runSec = () => {
    checks.security = verifySecurity({ target });
    gates['QG-SEC'] = checks.security;
  };
  const runVer = (opts = {}) => {
    checks.versioning = verifyVersioning({ target, ...opts });
    gates['QG-VER'] = checks.versioning;
  };
  const runDocs = () => {
    checks.docs = verifyDocs({ target });
    gates['QG-DOCS'] = checks.docs;
  };
  const runCont = () => {
    checks.containers = verifyContainers({ target });
    if (requireSbx && checks.containers?.optionalTools?.sbx?.status !== 'PASS') {
      checks.containers.status = 'BLOCKED';
      checks.containers.ok = false;
      checks.containers.errors = [...(checks.containers.errors || []), 'SBX_REQUIRED_BUT_UNAVAILABLE'];
    }
    gates['QG-CONT'] = checks.containers;
  };
  const runHarn = () => {
    checks.harness = verifyHarness({ target });
    gates['QG-HARN'] = checks.harness;
  };
  const runPub = async () => {
    checks.publication = await runOptionalLocalVerifier('verify-publication.mjs', 'verifyPublication', { target });
    gates['QG-PUB'] = checks.publication;
  };

  if (effectiveProfile === 'fast') {
    runConfig();
    await runArch();
    runCode();
    runPort();
    runSec();
    runVer();
  } else if (effectiveProfile === 'sandbox') {
    runConfig();
    await runArch();
    runCode();
    runCont();
    runPort();
    runSec();
  } else if (effectiveProfile === 'consumer') {
    runConfig();
    await runArch();
    runCode();
    runPort();
    runSec();
    runVer();
    runDocs();
    runCont();
    runHarn();
    if (fs.existsSync(path.join(target, 'execution-history.config.json'))) {
      checks.integration = await runOptionalLocalVerifier('verify-integration.mjs', 'verifyIntegration', { target });
      gates['QG-INT'] = checks.integration;
    }
  } else {
    // 'full', 'release', or 'legacy' (--delivery)
    if (['all', 'core', 'inspector', 'template', 'machine', 'projects', 'investigation'].includes(delivery)) {
      runConfig();
      await runArch();
    }
    if (['all', 'inspector', 'template', 'machine', 'projects', 'investigation'].includes(delivery)) {
      runPort();
    }
    if (effectiveProfile === 'full' || effectiveProfile === 'release') {
      runCode();
      runSec();
      runVer({
        checkDist: true,
        checkHistory: effectiveProfile === 'release',
      });
      runDocs();
      checks.inlineDocs = await runOptionalLocalVerifier('verify-inline-docs.mjs', 'verifyInlineDocs', { target }, 'NOT_APPLICABLE');
      gates['QG-INLINE'] = checks.inlineDocs;
      checks.skills = await runOptionalLocalVerifier('verify-skills.mjs', 'verifySkills', { target }, 'NOT_APPLICABLE');
      gates['QG-SKILL'] = checks.skills;
      checks.scripts = await runOptionalLocalVerifier('verify-scripts.mjs', 'verifyScripts', { target }, 'NOT_APPLICABLE');
      gates['QG-SCRIPT'] = checks.scripts;
      checks.workflows = await runOptionalLocalVerifier('verify-workflows.mjs', 'verifyWorkflows', { target }, 'NOT_APPLICABLE');
      gates['QG-CI'] = checks.workflows;
      checks.meta = await runOptionalLocalVerifier('verify-meta.mjs', 'verifyMeta', {}, 'NOT_APPLICABLE');
      gates['QG-META'] = checks.meta;
      runCont();
      runHarn();
      if (fs.existsSync(path.join(target, 'execution-history.config.json'))) {
        checks.integration = await runOptionalLocalVerifier('verify-integration.mjs', 'verifyIntegration', { target });
        gates['QG-INT'] = checks.integration;
      }
      await runPub();
    }
    if (delivery === 'all' || delivery === 'template') {
      checks.distributions = await runOptionalLocalVerifier('verify-distributions.mjs', 'verifyDistributions', { target });
      checks.template = await runOptionalLocalVerifier('verify-template.mjs', 'verifyTemplate', {
        target: path.join(target, 'dist', 'starter-kit'),
      });
      gates['QG-DIST'] = {
        status: (checks.distributions.status === 'PASS' && checks.template.status === 'PASS')
          ? 'PASS'
          : (checks.distributions.status === 'BLOCKED' || checks.template.status === 'BLOCKED' ? 'BLOCKED' : 'FAIL'),
        ok: Boolean(checks.distributions.ok && checks.template.ok),
        distributions: checks.distributions,
        template: checks.template,
      };
    }

    if (!skipTests) {
      const suiteResults = [];
      const addSuite = (key, dir) => {
        checks[key] = runTestSuite(target, dir);
        suiteResults.push(checks[key]);
      };
      if (delivery === 'all' || delivery === 'core') {
        addSuite('testCore', 'tests/core');
        addSuite('testConfig', 'tests/config');
      }
      if (delivery === 'all' || delivery === 'inspector') {
        addSuite('testInspector', 'tests/inspector');
      }
      if (delivery === 'all' || delivery === 'template') {
        addSuite('testIntegration', 'tests/integration');
        addSuite('testDistribution', 'tests/distribution');
        addSuite('testBoundaries', 'tests/boundaries');
      }
      if (delivery === 'all' || delivery === 'machine') {
        addSuite('testMachine', 'tests/machine');
      }
      if (delivery === 'all' || delivery === 'projects') {
        addSuite('testProjects', 'tests/projects');
      }
      if (delivery === 'all' || delivery === 'investigation') {
        addSuite('testInvestigation', 'tests/investigation');
      }
      if (effectiveProfile === 'full' || effectiveProfile === 'release') {
        addSuite('testQualityGates', 'tests/quality-gates');
        addSuite('testSecurity', 'tests/security');
        const knownDirs = new Set([
          'tests/core',
          'tests/config',
          'tests/inspector',
          'tests/integration',
          'tests/distribution',
          'tests/boundaries',
          'tests/machine',
          'tests/projects',
          'tests/investigation',
          'tests/quality-gates',
          'tests/security',
        ]);
        if (delivery === 'all') {
          for (const extra of discoverTestSuites(target)) {
            if (!knownDirs.has(extra.dir)) {
              addSuite(extra.key, extra.dir);
            }
          }
        }
      }

      const relevantSuites = suiteResults.filter((s) => s.status !== 'NOT_APPLICABLE');
      const allSuitesPass = relevantSuites.length > 0 && relevantSuites.every((s) => s.status === 'PASS');
      gates['QG-BEH'] = {
        status: relevantSuites.length === 0 ? 'NOT_RUN' : (allSuitesPass ? 'PASS' : 'FAIL'),
        ok: allSuitesPass,
        suitesCount: relevantSuites.length,
      };

      if (checks.testIntegration) {
        gates['QG-CONS'] = {
          status: checks.testIntegration.status,
          ok: checks.testIntegration.ok,
        };
      }
    } else if (effectiveProfile === 'release') {
      gates['QG-BEH'] = { status: 'NOT_RUN', ok: false, reason: 'SKIP_TESTS_FORBIDDEN_IN_RELEASE' };
      gates['QG-CONS'] = { status: 'NOT_RUN', ok: false, reason: 'SKIP_TESTS_FORBIDDEN_IN_RELEASE' };
    }
  }

  const summary = summarizeGates(gates);
  const statuses = [...Object.values(checks), ...Object.values(gates)].map((c) => c.status);
  const hasFailOrBlocked = statuses.some((s) => s === 'FAIL' || s === 'BLOCKED');
  const hasReleaseBlock = effectiveProfile === 'release' && statuses.some((s) => s === 'NOT_RUN');
  const ok = !hasFailOrBlocked && !hasReleaseBlock;

  const optionalToolsNotRun = [];
  for (const [gateId, gateObj] of Object.entries(gates)) {
    if (gateObj?.optionalTools && typeof gateObj.optionalTools === 'object') {
      for (const [toolName, info] of Object.entries(gateObj.optionalTools)) {
        if (info?.status === 'NOT_RUN') {
          optionalToolsNotRun.push({ gate: gateId, tool: toolName, status: 'NOT_RUN' });
        }
      }
    }
  }

  const report = {
    status: ok ? 'PASS' : 'FAIL',
    ok,
    profile: effectiveProfile,
    delivery,
    target,
    summary,
    optionalToolsNotRun,
    gates,
    checks,
  };

  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  process.exitCode = ok ? 0 : 1;
}

main();
