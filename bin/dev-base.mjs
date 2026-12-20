#!/usr/bin/env node
/**
 * @fileoverview CLI unificada `dev-base` (`bin/dev-base.mjs`).
 *
 * Subcomandos:
 *   machine inventory | machine doctor
 *   projects scan | projects list | projects doctor
 *   investigate collect
 *   starter-kit <flags...>
 */

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runStarterKitInit } from '../scripts/starter-kit/init.mjs';
import { collectInvestigationEvidence, writeInvestigationReport } from '../tools/investigation/index.mjs';
import { collectMachineInventory, runMachineDoctor } from '../tools/machine/index.mjs';
import { getArgValue, getArgValues } from '../tools/platform/index.mjs';
import { readProjectCatalog, runProjectDoctor, saveProjectCatalog, scanProjectRoots } from '../tools/projects/index.mjs';
import { listSandboxProfiles, planSandbox, probeSandboxHost, verifySandboxConfigs } from '../tools/sandbox/index.mjs';

function printHelp() {
  process.stdout.write(`dev-base — CLI Integrada de Engenharia Linux

Uso:
  node bin/dev-base.mjs machine inventory [--json]
  node bin/dev-base.mjs machine doctor [--json]
  node bin/dev-base.mjs projects scan --root <dir> [--root <dir2> ...] [--save] [--catalog <file>] [--json]
  node bin/dev-base.mjs projects list [--catalog <file>] [--json]
  node bin/dev-base.mjs projects doctor --target <dir> [--catalog <file>] [--json]
  node bin/dev-base.mjs investigate collect --workspace <dir> --output-dir <dir> [--topic <slug>] [--json]
  node bin/dev-base.mjs sandbox diagnose|profiles|plan|verify [--target <dir>] [--profile essential|full] [--clone] [--json]
  node bin/dev-base.mjs starter-kit --target <dir> [--modules base,fma,containers,sandbox,validation,execution-history] [--plan|--apply|--update|--rollback <id>|--remove]

Códigos de saída:
  0 = PASS / OK
  1 = FAIL (erro operacional ou de validação)
  2 = BLOCKED / uso inválido
`);
}

function emit(payload) {
  process.stdout.write(`${JSON.stringify(payload, null, 2)}\n`);
  if (payload.ok) process.exitCode = 0;
  else if (payload.status === 'BLOCKED') process.exitCode = 2;
  else process.exitCode = 1;
}

function main() {
  const args = process.argv.slice(2);
  if (args.length === 0 || args[0] === '--help' || args[0] === '-h') {
    printHelp();
    process.exitCode = 0;
    return;
  }

  const group = args[0];
  const sub = args[1] && !args[1].startsWith('--') ? args[1] : null;
  const rest = sub ? args.slice(2) : args.slice(1);

  if (group === 'machine') {
    if (sub === 'inventory') {
      emit({
        ok: true,
        status: 'PASS',
        command: 'machine inventory',
        data: collectMachineInventory(),
        warnings: [],
        errors: [],
      });
      return;
    }
    if (sub === 'doctor') {
      emit(runMachineDoctor());
      return;
    }
    emit({ ok: false, status: 'BLOCKED', command: 'machine', errors: ['UNKNOWN_MACHINE_SUBCOMMAND'] });
    return;
  }

  if (group === 'projects') {
    const catalogPath = getArgValue(rest, '--catalog');
    if (sub === 'scan') {
      const roots = getArgValues(rest, '--root');
      if (roots.length === 0) {
        emit({ ok: false, status: 'BLOCKED', command: 'projects scan', errors: ['AT_LEAST_ONE_ROOT_REQUIRED'] });
        return;
      }
      const scanRes = scanProjectRoots(roots);
      let saved = null;
      if (rest.includes('--save')) {
        saved = saveProjectCatalog(scanRes.projects, catalogPath);
      }
      emit({
        ok: true,
        status: 'PASS',
        command: 'projects scan',
        data: {
          ...scanRes,
          saved: Boolean(saved),
          catalogPath: saved?.catalogPath || null,
        },
        warnings: [],
        errors: [],
      });
      return;
    }
    if (sub === 'list') {
      const cat = readProjectCatalog(catalogPath);
      emit({
        ok: true,
        status: 'PASS',
        command: 'projects list',
        data: cat,
        warnings: [],
        errors: [],
      });
      return;
    }
    if (sub === 'doctor') {
      const target = getArgValue(rest, '--target') || process.cwd();
      emit(runProjectDoctor({ target, catalogPath }));
      return;
    }
    emit({ ok: false, status: 'BLOCKED', command: 'projects', errors: ['UNKNOWN_PROJECTS_SUBCOMMAND'] });
    return;
  }

  if (group === 'investigate') {
    if (sub === 'collect') {
      const workspace = getArgValue(rest, '--workspace');
      const outputDir = getArgValue(rest, '--output-dir');
      const topic = getArgValue(rest, '--topic') || 'general';
      const providerSourceRoot = getArgValue(rest, '--provider-source-root');
      if (!workspace || !outputDir) {
        emit({
          ok: false,
          status: 'BLOCKED',
          command: 'investigate collect',
          errors: ['WORKSPACE_AND_OUTPUT_DIR_REQUIRED'],
        });
        return;
      }
      const evRes = collectInvestigationEvidence({ workspace, topic, providerSourceRoot });
      if (!evRes.ok) {
        emit(evRes);
        return;
      }
      try {
        const reportRes = writeInvestigationReport({
          evidence: evRes.data,
          outputDir,
          topic,
          workspace,
        });
        emit({
          ok: true,
          status: 'PASS',
          command: 'investigate collect',
          data: {
            ...reportRes,
            evidence: evRes.data,
          },
          warnings: evRes.warnings,
          errors: [],
        });
      } catch (err) {
        emit({
          ok: false,
          status: 'FAIL',
          command: 'investigate collect',
          errors: [err instanceof Error ? err.message : String(err)],
        });
      }
      return;
    }
    emit({ ok: false, status: 'BLOCKED', command: 'investigate', errors: ['UNKNOWN_INVESTIGATE_SUBCOMMAND'] });
    return;
  }

  if (group === 'sandbox') {
    const target = getArgValue(rest, '--target') || process.cwd();
    const profile = getArgValue(rest, '--profile') || 'essential';
    const clone = rest.includes('--clone');
    if (sub === 'diagnose') {
      emit({ command: 'sandbox diagnose', ...probeSandboxHost() });
      return;
    }
    if (sub === 'profiles') {
      emit({ command: 'sandbox profiles', ...listSandboxProfiles({ target }) });
      return;
    }
    if (sub === 'plan') {
      emit({ command: 'sandbox plan', ...planSandbox({ target, profile, clone }) });
      return;
    }
    if (sub === 'verify') {
      emit({ command: 'sandbox verify', ...verifySandboxConfigs({ target }) });
      return;
    }
    emit({ ok: false, status: 'BLOCKED', command: 'sandbox', errors: ['UNKNOWN_SANDBOX_SUBCOMMAND'] });
    return;
  }

  if (group === 'starter-kit') {
    const skArgs = sub ? [sub, ...rest] : rest;
    let mode = 'plan';
    if (skArgs.includes('--apply')) mode = 'apply';
    else if (skArgs.includes('--update')) mode = 'update';
    else if (skArgs.includes('--remove')) mode = 'remove';
    else if (skArgs.includes('--rollback')) mode = 'rollback';

    const res = runStarterKitInit({
      target: getArgValue(skArgs, '--target') || process.cwd(),
      mode,
      modules: getArgValue(skArgs, '--modules'),
      gitInit: skArgs.includes('--git-init'),
      force: skArgs.includes('--force'),
      sourceRoot: getArgValue(skArgs, '--source'),
      backupDir: getArgValue(skArgs, '--backup-dir'),
      rollbackId: getArgValue(skArgs, '--rollback'),
    });
    emit({ ...res, command: `starter-kit ${mode}`, data: res, warnings: [] });
    return;
  }

  emit({ ok: false, status: 'BLOCKED', command: group, errors: [`UNKNOWN_COMMAND:${group}`] });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
