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

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runStarterKitInit } from '../scripts/starter-kit/init.mjs';
import { collectInvestigationEvidence, writeInvestigationReport } from '../tools/investigation/index.mjs';
import { collectMachineInventory, runMachineDoctor } from '../tools/machine/index.mjs';
import {
  compareProjectEnvironments,
  createLab,
  doctorLab,
  evaluateComparability,
  evaluateRequirementsCoverage,
  execInLab,
  executeRuntimeBootstrap,
  getLabContainers,
  getLabLogs,
  getLabProcesses,
  inspectLab,
  listExecutionSummaries,
  listExperiments,
  listLabTemplates,
  listLabs,
  loadProjectRequirements,
  openLab,
  planLab,
  planRuntimeBootstrap,
  removeLab,
  resolveLabPaths,
  startLab,
  stopLab,
  validateExperimentRecord,
  verifyLab,
} from '../tools/labs/index.mjs';
import { getArgValue, getArgValues, writeFileAtomic } from '../tools/platform/index.mjs';
import { readProjectCatalog, runProjectDoctor, saveProjectCatalog, scanProjectRoots } from '../tools/projects/index.mjs';
import {
  createTreeSnapshot,
  diffTreeSnapshots,
  formatTreeDiffMarkdown,
  formatTreeDiffText,
  formatTreeJson,
  formatTreeMarkdown,
  formatTreeText,
  listTreeSnapshots,
  loadTreeSnapshot,
  queryProjectTree,
  saveTreeSnapshot,
  scanProjectTree,
} from '../tools/tree-project/index.mjs';
import {
  checkDaemonStatus,
  createSbxBackend,
  diagnoseSandboxHost,
  formatSandboxDoctorHuman,
  getDaemonLogs,
  listSandboxProfiles,
  planSandbox,
  probeSandboxHost,
  resolveSbxExecutable,
  verifySandboxConfigs,
} from '../tools/sandbox/index.mjs';

function printHelp() {
  process.stdout.write(`dev-base — CLI Integrada de Engenharia Linux

Uso:
  node bin/dev-base.mjs machine inventory [--json]
  node bin/dev-base.mjs machine doctor [--json]
  node bin/dev-base.mjs projects scan --root <dir> [--root <dir2> ...] [--save] [--catalog <file>] [--json]
  node bin/dev-base.mjs projects list [--catalog <file>] [--json]
  node bin/dev-base.mjs projects doctor --target <dir> [--catalog <file>] [--json]
  node bin/dev-base.mjs tree scan|show|export --target <dir> [--mode working-tree|versioned|scoped|summary] [--path <subpath>] [--depth <n>] [--format json|markdown|text] [--output <file>] [--include-private] [--hashes]
  node bin/dev-base.mjs investigate collect --workspace <dir> --output-dir <dir> [--topic <slug>] [--json]
  node bin/dev-base.mjs sandbox diagnose|doctor|status|logs|profiles|plan|verify [--target <dir>] [--profile essential|full] [--clone] [--human] [--tail <n>] [--json]
  node bin/dev-base.mjs lab list|templates|plan|create|inspect|open|exec|start|stop|logs|processes|containers|verify|rm|doctor|requirements|compare|executions|experiments [flags]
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
    if (sub === 'doctor') {
      const sbxBin = getArgValue(rest, '--sbx-bin');
      const report = diagnoseSandboxHost({ sbxBin });
      if (rest.includes('--human') && !rest.includes('--json')) {
        process.stdout.write(formatSandboxDoctorHuman(report));
        process.exitCode = report.ok ? 0 : (report.status === 'BLOCKED' ? 2 : 1);
        return;
      }
      emit({ command: 'sandbox doctor', ...report });
      return;
    }
    if (sub === 'status') {
      const sbxBin = getArgValue(rest, '--sbx-bin') || 'sbx';
      const st = checkDaemonStatus({ sbxBin });
      emit({ command: 'sandbox status', status: st.ok ? 'PASS' : 'FAIL', ...st });
      return;
    }
    if (sub === 'logs') {
      const sbxBin = getArgValue(rest, '--sbx-bin') || 'sbx';
      const tail = Number(getArgValue(rest, '--tail') || 100);
      const lg = getDaemonLogs({ sbxBin, tail });
      emit({ command: 'sandbox logs', status: lg.ok ? 'PASS' : 'FAIL', ...lg });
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

  if (group === 'lab') {
    const target = getArgValue(rest, '--target') || process.cwd();
    const name = getArgValue(rest, '--name');
    const template = getArgValue(rest, '--template');
    const paramsFile = getArgValue(rest, '--params-file');
    const validationProfile = getArgValue(rest, '--validation-profile');
    const project = getArgValue(rest, '--project');
    const agent = getArgValue(rest, '--agent') || 'antigravity';
    const tail = Number(getArgValue(rest, '--tail') || 100);
    const cliFlags = {
      geminiDir: getArgValue(rest, '--gemini-dir'),
      ambienteDir: getArgValue(rest, '--ambiente-dir'),
      agentsDir: getArgValue(rest, '--agents-dir'),
      agyBin: getArgValue(rest, '--agy-bin'),
      sbxBin: getArgValue(rest, '--sbx-bin'),
      reposRoot: getArgValue(rest, '--repos-root'),
      contextDir: getArgValue(rest, '--context-dir'),
      configDir: getArgValue(rest, '--config-dir'),
      stateDir: getArgValue(rest, '--state-dir'),
      labStateRoot: getArgValue(rest, '--lab-state-root'),
      privateConfig: getArgValue(rest, '--private-config'),
    };
    const privateParams = {};
    for (const pair of getArgValues(rest, '--param')) {
      const eq = pair.indexOf('=');
      if (eq > 0) privateParams[pair.slice(0, eq)] = pair.slice(eq + 1);
    }

    if (sub === 'templates') {
      emit({ command: 'lab templates', ...listLabTemplates({ target }) });
      return;
    }
    if (sub === 'doctor') {
      emit({ command: 'lab doctor', ...doctorLab({ target, sbxBin: cliFlags.sbxBin }) });
      return;
    }
    if (sub === 'list') {
      emit({ command: 'lab list', ...listLabs({ cliFlags }) });
      return;
    }
    if (sub === 'plan') {
      emit({ command: 'lab plan', ...planLab({ target, template, name, privateParams, paramsFile, cliFlags }) });
      return;
    }
    if (sub === 'create') {
      if (!rest.includes('--confirm')) {
        emit({ ok: false, status: 'BLOCKED', command: 'lab create', errors: ['EXPLICIT_CONFIRMATION_REQUIRED:--confirm'] });
        return;
      }
      emit({ command: 'lab create', ...createLab({ target, template, name, privateParams, paramsFile, cliFlags }) });
      return;
    }
    if (sub === 'inspect') {
      const inspectName = name || (rest[0] && !rest[0].startsWith('-') ? rest[0] : undefined);
      emit({
        command: 'lab inspect',
        ...inspectLab({
          name: inspectName,
          cliFlags,
          includeContext: !rest.includes('--no-context'),
          writeReport: rest.includes('--write-report'),
          reportDir: getArgValue(rest, '--report-dir'),
        }),
      });
      return;
    }
    if (sub === 'start') {
      emit({ command: 'lab start', ...startLab({ name }) });
      return;
    }
    if (sub === 'stop') {
      emit({ command: 'lab stop', ...stopLab({ name }) });
      return;
    }
    if (sub === 'open') {
      const dryRun = !rest.includes('--apply');
      emit({ command: 'lab open', ...openLab({ name, project, agent, dryRun }) });
      return;
    }
    if (sub === 'exec') {
      const ddIdx = rest.indexOf('--');
      const argv = ddIdx >= 0 ? rest.slice(ddIdx + 1) : [];
      const workdir = getArgValue(rest, '--workdir');
      emit({ command: 'lab exec', ...execInLab({ name, argv, workdir }) });
      return;
    }
    if (sub === 'logs') {
      emit({ command: 'lab logs', ...getLabLogs({ name, tail, cliFlags }) });
      return;
    }
    if (sub === 'processes') {
      emit({ command: 'lab processes', ...getLabProcesses({ name }) });
      return;
    }
    if (sub === 'containers') {
      emit({ command: 'lab containers', ...getLabContainers({ name }) });
      return;
    }
    if (sub === 'verify') {
      emit({ command: 'lab verify', ...verifyLab({ name, target, template, validationProfile }) });
      return;
    }
    if (sub === 'runtime-bootstrap') {
      const repoDir = getArgValue(rest, '--repo-dir') || target;
      const runtimeSpecPath = getArgValue(rest, '--runtime-spec');
      let runtimeSpec = {};
      if (runtimeSpecPath) {
        runtimeSpec = JSON.parse(fs.readFileSync(path.resolve(runtimeSpecPath), 'utf8'));
      } else if (template) {
        const tplObj = JSON.parse(fs.readFileSync(path.resolve(template), 'utf8'));
        runtimeSpec = tplObj?.runtime && typeof tplObj.runtime === 'object' ? tplObj.runtime : {};
      }
      const autoDetect = rest.includes('--auto-detect') || Boolean(runtimeSpec.autoDetect);
      const applyMode = rest.includes('--apply');
      const planRes = planRuntimeBootstrap({ repoDir, autoDetect, runtimeSpec });
      if (!applyMode || !planRes.ok) {
        emit({ command: 'lab runtime-bootstrap', ...planRes });
        return;
      }
      if (!name) {
        emit({ ok: false, status: 'BLOCKED', command: 'lab runtime-bootstrap', errors: ['LAB_NAME_REQUIRED_FOR_APPLY'] });
        return;
      }
      const sbxRes = resolveSbxExecutable({ sbxBin: cliFlags.sbxBin });
      const backend = createSbxBackend({ sbxBin: sbxRes.executablePath || cliFlags.sbxBin || 'sbx' });
      const execRes = executeRuntimeBootstrap(backend, name, planRes, { dryRun: false });
      emit({ command: 'lab runtime-bootstrap', ...execRes });
      return;
    }
    if (sub === 'rm') {
      if (!rest.includes('--confirm')) {
        emit({ ok: false, status: 'BLOCKED', command: 'lab rm', errors: ['EXPLICIT_CONFIRMATION_REQUIRED:--confirm'] });
        return;
      }
      emit({ command: 'lab rm', ...removeLab({ name, target, template, force: rest.includes('--force'), cliFlags }) });
      return;
    }
    if (sub === 'requirements') {
      const reqRes = loadProjectRequirements(target);
      const coverage = evaluateRequirementsCoverage({ requirements: reqRes.requirements, environment: 'host' });
      emit({ command: 'lab requirements', status: reqRes.status, ...reqRes, coverage });
      return;
    }
    if (sub === 'compare') {
      const hostTarget = getArgValue(rest, '--host-target') || target;
      const hostDoc = runProjectDoctor({ target: hostTarget });
      const labInsp = name ? inspectLab({ name, cliFlags }) : { ok: false, detail: null };
      const projectId = getArgValue(rest, '--project') || hostDoc.data?.projectId || path.basename(hostTarget);
      const cmp = compareProjectEnvironments({
        hostProject: { projectId, branch: hostDoc.data?.git?.branch, commit: hostDoc.data?.git?.head, dirty: hostDoc.data?.git?.dirty },
        labProject: { projectId: labInsp.ok ? projectId : null, branch: labInsp.detail?.branch || null, commit: labInsp.detail?.commit || null },
      });
      emit({ command: 'lab compare', status: cmp.ok ? 'PASS' : 'BLOCKED', ...cmp });
      return;
    }
    if (sub === 'executions') {
      const limit = Number(getArgValue(rest, '--limit') || 50);
      const summary = listExecutionSummaries({
        providerSourceRoot: getArgValue(rest, '--provider-source-root'),
        projectFilter: project,
        environmentFilter: getArgValue(rest, '--environment'),
        statusFilter: getArgValue(rest, '--status'),
        limit,
      });
      emit({ command: 'lab executions', status: 'PASS', ...summary });
      return;
    }
    if (sub === 'experiments') {
      const paths = resolveLabPaths({ cliFlags });
      const action = getArgValue(rest, '--action') || 'list';
      if (action === 'validate') {
        const f = getArgValue(rest, '--file');
        if (!f || !fs.existsSync(f)) {
          emit({ ok: false, status: 'BLOCKED', command: 'lab experiments', errors: ['EXPERIMENT_FILE_REQUIRED'] });
          return;
        }
        const parsed = JSON.parse(fs.readFileSync(f, 'utf8'));
        const val = validateExperimentRecord(parsed);
        emit({ command: 'lab experiments validate', status: val.ok ? 'PASS' : 'FAIL', ...val });
        return;
      }
      if (action === 'compare') {
        const exps = listExperiments(paths.stateDir);
        if (exps.length < 2) {
          emit({ ok: true, status: 'PASS', command: 'lab experiments compare', comparable: false, reason: 'FEWER_THAN_TWO_EXPERIMENTS', experiments: exps });
          return;
        }
        const cmp = evaluateComparability(exps[0], exps[1]);
        emit({ ok: true, status: 'PASS', command: 'lab experiments compare', ...cmp, pair: [exps[0].id, exps[1].id] });
        return;
      }
      const items = listExperiments(paths.stateDir);
      emit({ ok: true, status: 'PASS', command: 'lab experiments list', experiments: items });
      return;
    }
    emit({ ok: false, status: 'BLOCKED', command: 'lab', errors: ['UNKNOWN_LAB_SUBCOMMAND'] });
    return;
  }

  if (group === 'tree') {
    const target = getArgValue(rest, '--target') || process.cwd();
    const mode = getArgValue(rest, '--mode') || 'working-tree';
    const subpath = getArgValue(rest, '--path');
    const depthRaw = getArgValue(rest, '--depth');
    const includePrivate = rest.includes('--include-private');
    const includeHashes = rest.includes('--hashes');

    if (sub === 'scan') {
      const res = scanProjectTree({
        target,
        mode,
        subpath,
        maxDepth: depthRaw,
        includePrivate,
        includeHashes,
      });
      emit({ ...res, command: 'tree scan' });
      return;
    }

    if (sub === 'show') {
      const res = scanProjectTree({
        target,
        mode,
        subpath,
        maxDepth: depthRaw,
        includePrivate,
        includeHashes,
      });
      if (!res.ok) {
        emit({ ...res, command: 'tree show' });
        return;
      }
      process.stdout.write(formatTreeText(res));
      process.exitCode = 0;
      return;
    }

    if (sub === 'export') {
      const format = (getArgValue(rest, '--format') || 'json').toLowerCase();
      const output = getArgValue(rest, '--output');
      if (!['json', 'markdown', 'text'].includes(format)) {
        emit({ ok: false, status: 'BLOCKED', command: 'tree export', errors: [`INVALID_EXPORT_FORMAT:${format}`] });
        return;
      }
      const res = scanProjectTree({
        target,
        mode,
        subpath,
        maxDepth: depthRaw,
        includePrivate,
        includeHashes,
      });
      if (!res.ok) {
        emit({ ...res, command: 'tree export' });
        return;
      }
      const formatted = format === 'markdown'
        ? formatTreeMarkdown(res)
        : format === 'text'
          ? formatTreeText(res)
          : formatTreeJson(res);
      if (output) {
        const outPath = path.resolve(output);
        writeFileAtomic(outPath, formatted);
        emit({
          ok: true,
          status: 'PASS',
          command: 'tree export',
          format,
          output: outPath,
          structuralHash: res.structuralHash,
          totalNodes: res.summary?.totalNodes ?? 0,
        });
        return;
      }
      process.stdout.write(formatted);
      process.exitCode = 0;
      return;
    }

    if (sub === 'snapshot') {
      const storeDir = getArgValue(rest, '--store') || path.join(path.resolve(target), '.local', 'tree-snapshots');
      const label = getArgValue(rest, '--label');
      const scanRes = scanProjectTree({
        target,
        mode,
        subpath,
        maxDepth: depthRaw,
        includePrivate,
        includeHashes,
      });
      if (!scanRes.ok) {
        emit({ ...scanRes, command: 'tree snapshot' });
        return;
      }
      const snap = createTreeSnapshot(scanRes, { label });
      if (!snap.ok) {
        emit({ ...snap, command: 'tree snapshot' });
        return;
      }
      const saved = saveTreeSnapshot(snap, { storeDir });
      emit({
        ...saved,
        command: 'tree snapshot',
        structuralHash: snap.structuralHash,
        label: snap.label,
        totalNodes: snap.summary?.totalNodes ?? 0,
      });
      return;
    }

    if (sub === 'snapshots') {
      const storeDir = getArgValue(rest, '--store') || path.join(path.resolve(target), '.local', 'tree-snapshots');
      emit({ command: 'tree snapshots', ...listTreeSnapshots({ storeDir }) });
      return;
    }

    if (sub === 'diff') {
      const storeDir = getArgValue(rest, '--store') || path.join(path.resolve(target), '.local', 'tree-snapshots');
      const baseRef = getArgValue(rest, '--base');
      const targetRef = getArgValue(rest, '--to') || 'latest';
      const format = (getArgValue(rest, '--format') || 'json').toLowerCase();
      if (!baseRef) {
        emit({ ok: false, status: 'BLOCKED', command: 'tree diff', errors: ['MISSING_BASE_SNAPSHOT_REF'] });
        return;
      }
      const baseSnap = loadTreeSnapshot({ storeDir, snapshotIdOrPath: baseRef });
      if (!baseSnap.ok) {
        emit({ ...baseSnap, command: 'tree diff' });
        return;
      }
      const targetSnap = loadTreeSnapshot({ storeDir, snapshotIdOrPath: targetRef });
      if (!targetSnap.ok) {
        emit({ ...targetSnap, command: 'tree diff' });
        return;
      }
      const diffRes = diffTreeSnapshots(baseSnap, targetSnap);
      if (format === 'text') {
        process.stdout.write(formatTreeDiffText(diffRes));
        process.exitCode = diffRes.ok ? 0 : 2;
        return;
      }
      if (format === 'markdown') {
        process.stdout.write(formatTreeDiffMarkdown(diffRes));
        process.exitCode = diffRes.ok ? 0 : 2;
        return;
      }
      emit({ ...diffRes, command: 'tree diff' });
      return;
    }

    if (sub === 'query') {
      const storeDir = getArgValue(rest, '--store') || path.join(path.resolve(target), '.local', 'tree-snapshots');
      const snapshotRef = getArgValue(rest, '--snapshot');
      const format = (getArgValue(rest, '--format') || 'json').toLowerCase();
      const baseData = snapshotRef
        ? loadTreeSnapshot({ storeDir, snapshotIdOrPath: snapshotRef })
        : scanProjectTree({
          target,
          mode,
          subpath,
          maxDepth: depthRaw,
          includePrivate,
          includeHashes,
        });
      if (!baseData.ok) {
        emit({ ...baseData, command: 'tree query' });
        return;
      }
      const qRes = queryProjectTree(baseData, {
        classification: getArgValue(rest, '--classification'),
        type: getArgValue(rest, '--type'),
        pathPrefix: getArgValue(rest, '--prefix'),
        extension: getArgValue(rest, '--ext'),
        gitStatus: getArgValue(rest, '--git-status'),
        maxDepth: depthRaw,
        namePattern: getArgValue(rest, '--name'),
      });
      if (format === 'text' || format === 'markdown') {
        const adapted = {
          ...qRes,
          project: baseData.project || { name: path.basename(path.resolve(target)) },
          scope: baseData.scope || { mode: 'query', subpath: '.' },
          structuralHash: baseData.structuralHash || 'query',
        };
        process.stdout.write(format === 'markdown' ? formatTreeMarkdown(adapted) : formatTreeText(adapted));
        process.exitCode = qRes.ok ? 0 : 2;
        return;
      }
      emit({ ...qRes, command: 'tree query' });
      return;
    }

    emit({ ok: false, status: 'BLOCKED', command: 'tree', errors: ['UNKNOWN_TREE_SUBCOMMAND'] });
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
