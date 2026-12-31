/**
 * @fileoverview CLI administrativa do projeto consumidor para o Execution History.
 *
 * Responsabilidade:
 * Expor comandos determinísticos no escopo estrito do projeto autorizado
 * (diagnóstico `--doctor`, listagem, inspeção, exportação, verificação,
 * reconciliação, recuperação, reorganização e status).
 * Nunca expõe descoberta global de workspaces (`--list-workspaces`).
 */

import fs from 'node:fs';
import path from 'node:path';
import {
  discoverProjectConversations,
  getSegmentByLogicalId,
  getSessionCutState,
  muteConversation,
  planFormatAndNamingMigration,
  readJsonIfExists,
  readMutedSessions,
  readRegistryReadOnly,
  reconcileStorage,
  recoverConversations,
  renameConversationHistory,
  reorganizeLegacyLayout,
  resolveBootstrapConfig,
  runBootstrapPipeline,
  startNewLogicalSession,
  unmuteConversation,
  validateBootstrapConfig,
  verifyBootstrapStorage,
} from '../../tools/execution-history/index.mjs';

function getArgValue(args, flag) {
  const idx = args.indexOf(flag);
  if (idx === -1) return null;
  let nextIdx = idx + 1;
  if (args[nextIdx] === '--') nextIdx += 1;
  if (args[nextIdx] && !args[nextIdx].startsWith('--')) {
    return args[nextIdx];
  }
  return null;
}

function getArgValues(args, flag) {
  const values = [];
  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === flag && args[i + 1] && !args[i + 1].startsWith('--')) {
      values.push(args[i + 1]);
    }
  }
  return values;
}

function buildConfigFromArgs(args) {
  const opts = {};
  const ws = getArgValue(args, '--workspace');
  const projectName = getArgValue(args, '--project-name');
  const projectId = getArgValue(args, '--project-id');
  const dirKey = getArgValue(args, '--directory-key');
  const centralDir = getArgValue(args, '--central-dir');
  const mirrorDir = getArgValue(args, '--mirror-dir');
  const stateDir = getArgValue(args, '--state-dir');
  const sourceRoot = getArgValue(args, '--provider-source-root');
  if (ws) opts.expectedWorkspaceRoot = ws;
  if (projectName) opts.projectName = projectName;
  if (projectId) opts.projectIdentifier = projectId;
  if (dirKey) opts.directoryKey = dirKey;
  if (centralDir) opts.centralDir = centralDir;
  if (mirrorDir) opts.mirrorDir = mirrorDir;
  if (args.includes('--no-mirror')) opts.noMirror = true;
  if (stateDir) opts.stateDir = stateDir;
  if (sourceRoot) opts.allowedSourceRoots = [sourceRoot];
  const allowedWorkspaces = getArgValues(args, '--allowed-workspace');
  if (allowedWorkspaces.length > 0) opts.allowedAdditionalWorkspaces = allowedWorkspaces;
  const baseConfig = resolveBootstrapConfig(opts);
  const scope = getArgValue(args, '--scope');
  if (scope === 'ambiente') {
    return resolveBootstrapConfig({
      ...opts,
      expectedWorkspaceRoot: baseConfig.expectedWorkspaceRoot,
      projectName: opts.projectName || `${baseConfig.projectName} (Ambiente)`,
      projectIdentifier: opts.projectIdentifier || `${baseConfig.projectIdentifier}-ambiente`,
      directoryKey: opts.directoryKey || `${baseConfig.directoryKey}-ambiente`,
      mirrorDir: opts.noMirror ? undefined : (opts.mirrorDir || path.join(baseConfig.expectedWorkspaceRoot, 'records', 'ambiente')),
    });
  }
  return baseConfig;
}

function inspectStopHook(workspaceRoot) {
  const agentsDir = path.join(workspaceRoot, '.agents');
  const hooksPath = path.join(agentsDir, 'hooks.json');
  if (!fs.existsSync(hooksPath)) {
    return { exists: false, validJson: false, handlerFound: false, handlerPath: null, error: 'HOOKS_JSON_MISSING' };
  }
  let parsed;
  try {
    parsed = JSON.parse(fs.readFileSync(hooksPath, 'utf8'));
  } catch (err) {
    return { exists: true, validJson: false, handlerFound: false, handlerPath: null, error: `INVALID_HOOKS_JSON:${err.message}` };
  }

  const stopEntries = parsed?.['execution-history-bootstrap']?.Stop;
  if (!Array.isArray(stopEntries) || stopEntries.length === 0) {
    return { exists: true, validJson: true, handlerFound: false, handlerPath: null, error: 'STOP_HOOK_ENTRY_MISSING' };
  }

  const cmd = String(stopEntries[0]?.command || '');
  const parts = cmd.trim().split(/\s+/);
  const scriptArg = parts.find((p) => p.endsWith('.mjs') || p.endsWith('.js')) || parts[1] || '';
  if (!scriptArg) {
    return { exists: true, validJson: true, handlerFound: false, handlerPath: null, error: 'HOOK_HANDLER_NOT_SPECIFIED' };
  }

  const resolvedHandler = path.resolve(agentsDir, scriptArg);
  const handlerFound = fs.existsSync(resolvedHandler);
  return {
    exists: true,
    validJson: true,
    handlerFound,
    handlerPath: resolvedHandler,
    error: handlerFound ? null : 'HOOK_HANDLER_NOT_FOUND',
  };
}

function runDoctor(config) {
  const nodeMajor = Number(process.versions.node.split('.')[0]);
  const nodeOk = Number.isFinite(nodeMajor) && nodeMajor >= 24;
  const cfgValidation = validateBootstrapConfig(config);
  const hookCheck = inspectStopHook(config.expectedWorkspaceRoot);
  const registry = readRegistryReadOnly(config.stateDir);
  const pendingQueue = readJsonIfExists(path.join(config.stateDir, 'pending-queue.json')) || { items: [] };
  const diagPath = path.join(config.stateDir, 'diagnostics.jsonl');
  const diagCount = fs.existsSync(diagPath)
    ? fs.readFileSync(diagPath, 'utf8').split(/\r?\n/).filter(Boolean).length
    : 0;

  return {
    ok: nodeOk && cfgValidation.valid && hookCheck.exists && hookCheck.validJson && hookCheck.handlerFound,
    nodeVersion: process.versions.node,
    nodeSupported: nodeOk,
    coreVersion: config.bootstrapVersion,
    configValid: cfgValidation.valid,
    configErrors: cfgValidation.errors,
    workspaceRoot: config.expectedWorkspaceRoot,
    projectIdentifier: config.projectIdentifier,
    centralDir: config.centralDir,
    mirrorDir: config.mirrorDir,
    mirrorEnabled: config.mirrorEnabled,
    stateDir: config.stateDir,
    providerSourceRoots: config.allowedSourceRoots,
    hooksConfigured: hookCheck.exists,
    hooksJsonValid: hookCheck.validJson,
    hookHandlerFound: hookCheck.handlerFound,
    hookHandlerPath: hookCheck.handlerPath,
    hookError: hookCheck.error,
    registryPresent: Boolean(registry),
    pendingQueueCount: pendingQueue.items.length,
    mutedSessionsCount: Object.keys(readMutedSessions(config.stateDir).sessions || {}).length,
    diagnosticsCount: diagCount,
  };
}

function main() {
  const args = process.argv.slice(2);
  const config = buildConfigFromArgs(args);
  const apply = args.includes('--apply');
  const dryRun = args.includes('--dry-run');

  if (args.includes('--doctor')) {
    const report = runDoctor(config);
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
    process.exitCode = report.ok ? 0 : 1;
    return;
  }

  if (args.includes('--list')) {
    const registry = readRegistryReadOnly(config.stateDir);
    const discovery = discoverProjectConversations({ config, registry });
    process.stdout.write(`${JSON.stringify(discovery, null, 2)}\n`);
    process.exitCode = 0;
    return;
  }

  if (args.includes('--inspect')) {
    const id = getArgValue(args, '--inspect');
    if (!id) {
      process.stderr.write('Usage: node scripts/history/cli.mjs --inspect <conversationId>\n');
      process.exitCode = 1;
      return;
    }
    const registry = readRegistryReadOnly(config.stateDir);
    const discovery = discoverProjectConversations({ config, registry });
    const discovered = discovery.conversations.find((c) => c.conversationId === id) || null;
    const regEntry = registry?.conversations?.[id] || null;
    const cutState = getSessionCutState(config.stateDir, id);
    const ok = Boolean(discovered || regEntry || cutState);
    process.stdout.write(`${JSON.stringify({ ok, conversationId: id, discovered, registryEntry: regEntry, cutState }, null, 2)}\n`);
    process.exitCode = ok ? 0 : 1;
    return;
  }

  if (args.includes('--status')) {
    const registry = readRegistryReadOnly(config.stateDir);
    const verification = verifyBootstrapStorage({ config, checkCoverage: true });
    process.stdout.write(
      `${JSON.stringify(
        {
          ok: verification.ok,
          latestConversationId: registry?.latestConversationId || null,
          coverage: verification.coverage,
          latestCheck: verification.latestCheck,
          mirrorCheck: verification.mirrorCheck,
          findings: verification.findings,
        },
        null,
        2,
      )}\n`,
    );
    process.exitCode = verification.ok ? 0 : 1;
    return;
  }

  if (args.includes('--verify')) {
    const report = verifyBootstrapStorage({ config, checkCoverage: true });
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
    process.exitCode = report.ok ? 0 : 1;
    return;
  }

  if (args.includes('--reconcile')) {
    const report = reconcileStorage({ config, apply });
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
    process.exitCode = report.ok ? 0 : 1;
    return;
  }

  if (args.includes('--recover')) {
    const id = getArgValue(args, '--id');
    const report = recoverConversations({ config, conversationId: id, apply });
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
    process.exitCode = report.ok ? 0 : 1;
    return;
  }

  if (args.includes('--reorganize')) {
    const report = reorganizeLegacyLayout({ config, apply });
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
    process.exitCode = report.ok ? 0 : 1;
    return;
  }

  if (args.includes('--migrate-plan')) {
    const report = planFormatAndNamingMigration({ config });
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
    process.exitCode = report.ok ? 0 : 1;
    return;
  }

  if (args.includes('--rename')) {
    const id = getArgValue(args, '--rename');
    const newTitle = getArgValue(args, '--title');
    if (!id || !newTitle) {
      process.stderr.write('Usage: node scripts/history/cli.mjs --rename <conversationId> --title "<title>" [--apply]\n');
      process.exitCode = 1;
      return;
    }
    const report = renameConversationHistory({ config, conversationId: id, newTitle, apply });
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
    process.exitCode = report.ok ? 0 : 1;
    return;
  }

  if (args.includes('--export')) {
    const target = getArgValue(args, '--export');
    if (!target) {
      process.stderr.write('Usage: node scripts/history/cli.mjs --export <conversationId|payload.json> [--dry-run]\n');
      process.exitCode = 1;
      return;
    }
    let payload;
    let requireTranscriptPath = false;
    if (fs.existsSync(target) && fs.statSync(target).isFile()) {
      payload = JSON.parse(fs.readFileSync(target, 'utf8'));
      requireTranscriptPath = Boolean(payload.transcriptPath);
    } else {
      payload = {
        conversationId: target,
        workspacePaths: [config.expectedWorkspaceRoot],
        fullyIdle: true,
      };
    }
    const result = runBootstrapPipeline({
      payload,
      config,
      dryRun,
      requireTranscriptPath,
      triggerReason: dryRun ? 'cli-dry-run' : 'cli-export',
    });
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
    process.exitCode = result.ok ? 0 : 1;
    return;
  }

  if (args.includes('--mute')) {
    const id = getArgValue(args, '--mute');
    if (!id) {
      process.stderr.write(
        'Usage: node scripts/history/cli.mjs --mute <conversationId> [--reason "<text>"] [--seal] [--full|--delta] [--last-turns <N>] [--since <ISO>] [--until <ISO>] [--scope ambiente]\n',
      );
      process.exitCode = 1;
      return;
    }
    const reason = getArgValue(args, '--reason');
    const seal = args.includes('--seal');
    const rawLastTurns = getArgValue(args, '--last-turns');
    const parsedLastTurns = rawLastTurns ? Number.parseInt(rawLastTurns, 10) : null;
    const cutScope = {
      mode: args.includes('--full') ? 'full' : 'delta',
      lastTurns: Number.isInteger(parsedLastTurns) && parsedLastTurns >= 1 ? parsedLastTurns : null,
      since: getArgValue(args, '--since'),
      until: getArgValue(args, '--until'),
    };
    const cutRes = runBootstrapPipeline({
      payload: {
        conversationId: id,
        workspacePaths: [config.expectedWorkspaceRoot],
        fullyIdle: true,
      },
      config,
      saveCutSnapshot: true,
      ignoreMute: true,
      cutScope,
      requireTranscriptPath: false,
      triggerReason: 'cli-mute-cut',
    });
    const muteRes = muteConversation(config.stateDir, id, {
      reason,
      seal,
      cutRelativePath: cutRes.ok ? cutRes.cut?.relativePath || null : null,
    });
    process.stdout.write(`${JSON.stringify({ ...muteRes, cutSnapshot: cutRes.ok ? cutRes.cut : null }, null, 2)}\n`);
    process.exitCode = muteRes.ok ? 0 : 1;
    return;
  }

  if (args.includes('--unmute')) {
    const id = getArgValue(args, '--unmute');
    if (!id) {
      process.stderr.write('Usage: node scripts/history/cli.mjs --unmute <conversationId> [--force-sealed] [--scope ambiente]\n');
      process.exitCode = 1;
      return;
    }
    const forceSealed = args.includes('--force-sealed');
    const res = unmuteConversation(config.stateDir, id, { forceSealed });
    process.stdout.write(`${JSON.stringify(res, null, 2)}\n`);
    process.exitCode = res.ok ? 0 : 1;
    return;
  }

  if (args.includes('--list-muted')) {
    const data = readMutedSessions(config.stateDir);
    process.stdout.write(`${JSON.stringify(data, null, 2)}\n`);
    process.exitCode = 0;
    return;
  }

  if (args.includes('--new-session')) {
    const id = getArgValue(args, '--new-session');
    if (!id) {
      process.stderr.write('Usage: node scripts/history/cli.mjs --new-session <conversationId> [--title "<title>"]\n');
      process.exitCode = 1;
      return;
    }
    const title = getArgValue(args, '--title');
    const registry = readRegistryReadOnly(config.stateDir);
    const parentIndex = registry?.parentIndex || {};
    let current = id;
    const seen = new Set([current]);
    while (parentIndex[current] && !seen.has(parentIndex[current])) {
      current = parentIndex[current];
      seen.add(current);
    }
    const byLogical = getSegmentByLogicalId(config.stateDir, current);
    const physicalRootId = byLogical?.physicalConversationId || current;
    const res = startNewLogicalSession(config.stateDir, physicalRootId, { title });
    process.stdout.write(`${JSON.stringify(res, null, 2)}\n`);
    process.exitCode = res.ok ? 0 : 1;
    return;
  }

  process.stderr.write(
    'Usage: node scripts/history/cli.mjs [--doctor | --list | --inspect <id> | --status | --verify | --export <id|file> [--dry-run] | --reconcile [--apply] | --recover [--id <id>] [--apply] | --reorganize [--apply] | --migrate-plan | --rename <id> --title "<title>" [--apply] | --mute <id> [--reason "<text>"] [--seal] | --unmute <id> [--force-sealed] | --list-muted | --new-session <id> [--title "<title>"]] [--workspace <dir>] [--scope ambiente] [--no-mirror]\n',
  );
  process.exitCode = 1;
}

main();
