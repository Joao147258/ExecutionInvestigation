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
import { collectInvestigationEvidence } from '../tools/investigation/collector.mjs';
import { writeInvestigationReport } from '../tools/investigation/report.mjs';
import { runMachineDoctor } from '../tools/machine/doctor.mjs';
import { collectMachineInventory } from '../tools/machine/inventory.mjs';
import { readProjectCatalog, saveProjectCatalog } from '../tools/projects/catalog.mjs';
import { runProjectDoctor } from '../tools/projects/doctor.mjs';
import { scanProjectRoots } from '../tools/projects/scanner.mjs';

function getArgValues(args, flag) {
  const out = [];
  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === flag && args[i + 1] && !args[i + 1].startsWith('--')) {
      out.push(args[i + 1]);
    }
  }
  return out;
}

function getArgValue(args, flag) {
  const vals = getArgValues(args, flag);
  return vals.length > 0 ? vals[0] : null;
}

function printHelp() {
  process.stdout.write(`dev-base — CLI Integrada de Engenharia Linux

Uso:
  node bin/dev-base.mjs machine inventory [--json]
  node bin/dev-base.mjs machine doctor [--json]
  node bin/dev-base.mjs projects scan --root <dir> [--root <dir2> ...] [--save] [--catalog <file>] [--json]
  node bin/dev-base.mjs projects list [--catalog <file>] [--json]
  node bin/dev-base.mjs projects doctor --target <dir> [--catalog <file>] [--json]
  node bin/dev-base.mjs investigate collect --workspace <dir> --output-dir <dir> [--topic <slug>] [--json]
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
      const reportRes = writeInvestigationReport({ evidence: evRes.data, outputDir, topic });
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
      return;
    }
    emit({ ok: false, status: 'BLOCKED', command: 'investigate', errors: ['UNKNOWN_INVESTIGATE_SUBCOMMAND'] });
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
