/**
 * @fileoverview Dispatcher e construtor de planos de execução do launcher `ambiente` (`tools/launcher/dispatcher.mjs`).
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { checkForbiddenPaths, resolveBinary, resolveLauncherProfile } from './config.mjs';

const RESERVED_SUBCOMMANDS = new Set(['exec', 'historico', 'privado']);

/**
 * Analisa argumentos da CLI com precedência determinística entre flags do launcher e subcomandos.
 *
 * Precedência:
 * 1. Opções iniciais do launcher (`--config <path>`, `--dry-run`, `--no-instruction`, `--help`/`-h`)
 * 2. Separador `--` -> abre sessão `agy` repassando o restante literalmente
 * 3. Sem argumentos restantes -> abre sessão `agy`
 * 4. Subcomandos reservados (`exec`, `historico`, `privado`)
 * 5. Qualquer outro primeiro token -> encaminhamento legado para a CLI privada
 *
 * @param {string[]} argv
 * @returns {{
 *   ok: boolean,
 *   action: 'help'|'session'|'exec'|'historico'|'privado'|'legacy'|'error',
 *   configPath: string | null,
 *   dryRun: boolean,
 *   includeInstruction: boolean,
 *   extraAgyArgs: string[],
 *   forwardArgs: string[],
 *   errors: string[],
 * }}
 */
export function parseDispatcherArgs(argv) {
  let configPath = null;
  let profile = null;
  let dryRun = false;
  let includeInstruction = true;
  let index = 0;

  while (index < argv.length) {
    const token = argv[index];
    if (token === '--dry-run') {
      dryRun = true;
      index += 1;
      continue;
    }
    if (token === '--no-instruction') {
      includeInstruction = false;
      index += 1;
      continue;
    }
    if (token === '--profile') {
      const next = argv[index + 1];
      if (!next || next.startsWith('--')) {
        return {
          ok: false,
          action: 'error',
          configPath: null,
          profile: null,
          dryRun,
          includeInstruction,
          extraAgyArgs: [],
          forwardArgs: [],
          errors: ['MISSING_PROFILE_VALUE'],
        };
      }
      profile = next;
      index += 2;
      continue;
    }
    if (token.startsWith('--profile=')) {
      const val = token.slice('--profile='.length);
      if (!val) {
        return {
          ok: false,
          action: 'error',
          configPath: null,
          profile: null,
          dryRun,
          includeInstruction,
          extraAgyArgs: [],
          forwardArgs: [],
          errors: ['MISSING_PROFILE_VALUE'],
        };
      }
      profile = val;
      index += 1;
      continue;
    }
    if (token === '--config') {
      const next = argv[index + 1];
      if (!next || next.startsWith('--')) {
        return {
          ok: false,
          action: 'error',
          configPath: null,
          profile: null,
          dryRun,
          includeInstruction,
          extraAgyArgs: [],
          forwardArgs: [],
          errors: ['MISSING_CONFIG_VALUE'],
        };
      }
      configPath = next;
      index += 2;
      continue;
    }
    if (token.startsWith('--config=')) {
      const val = token.slice('--config='.length);
      if (!val) {
        return {
          ok: false,
          action: 'error',
          configPath: null,
          profile: null,
          dryRun,
          includeInstruction,
          extraAgyArgs: [],
          forwardArgs: [],
          errors: ['MISSING_CONFIG_VALUE'],
        };
      }
      configPath = val;
      index += 1;
      continue;
    }
    if (token === '--help' || token === '-h') {
      return {
        ok: true,
        action: 'help',
        configPath,
        profile,
        dryRun,
        includeInstruction,
        extraAgyArgs: [],
        forwardArgs: [],
        errors: [],
      };
    }
    break;
  }

  const remaining = argv.slice(index);
  if (remaining.length === 0) {
    return {
      ok: true,
      action: 'session',
      configPath,
      profile,
      dryRun,
      includeInstruction,
      extraAgyArgs: [],
      forwardArgs: [],
      errors: [],
    };
  }

  const first = remaining[0];
  if (first === '--') {
    return {
      ok: true,
      action: 'session',
      configPath,
      profile,
      dryRun,
      includeInstruction,
      extraAgyArgs: remaining.slice(1),
      forwardArgs: [],
      errors: [],
    };
  }

  if (RESERVED_SUBCOMMANDS.has(first)) {
    return {
      ok: true,
      action: first,
      configPath,
      profile,
      dryRun,
      includeInstruction,
      extraAgyArgs: [],
      forwardArgs: remaining.slice(1),
      errors: [],
    };
  }

  return {
    ok: true,
    action: 'legacy',
    configPath,
    profile,
    dryRun,
    includeInstruction,
    extraAgyArgs: [],
    forwardArgs: remaining,
    errors: [],
  };
}

function isExistingDirectory(dirPath) {
  try {
    return fs.statSync(dirPath).isDirectory();
  } catch {
    return false;
  }
}

function safeCanonicalPath(dirPath) {
  try {
    return fs.realpathSync(dirPath);
  } catch {
    return path.resolve(dirPath);
  }
}

/**
 * Monta o plano de abertura da sessão `agy` a partir da raiz do InvestigationExecute.
 *
 * @param {{
 *   config: object,
 *   extraAgyArgs?: string[],
 *   includeInstruction?: boolean,
 *   env?: NodeJS.ProcessEnv,
 *   homeDir?: string,
 * }} options
 * @returns {{
 *   ok: boolean,
 *   exitCode: number,
 *   cwd?: string,
 *   command?: string,
 *   args?: string[],
 *   resolvedAddDirs?: string[],
 *   referenceFiles?: string[],
 *   instructionFile?: string | null,
 *   warnings: string[],
 *   errors: string[],
 * }}
 */
export function buildSessionPlan({
  config,
  profile = null,
  extraAgyArgs = [],
  includeInstruction = true,
  env = process.env,
  homeDir = os.homedir(),
}) {
  const errors = [];
  const warnings = [];

  const invRoot = config.investigationExecuteRoot;
  const devBasePath = path.join(invRoot, 'bin', 'dev-base.mjs');
  if (!isExistingDirectory(invRoot) || !fs.existsSync(devBasePath)) {
    errors.push(`INVESTIGATION_EXECUTE_UNAVAILABLE:${invRoot}`);
  }

  const agyRes = resolveBinary(config.agyBinary, { env, homeDir });
  if (!agyRes.found || !agyRes.path) {
    errors.push(`AGY_BINARY_NOT_FOUND:${config.agyBinary}`);
  }

  const profRes = resolveLauncherProfile(config, profile);
  if (!profRes.ok) {
    errors.push(profRes.error);
  }

  if (errors.length > 0) {
    return { ok: false, exitCode: 1, warnings, errors };
  }

  const forbiddenCheck = checkForbiddenPaths({
    rootDir: invRoot,
    candidateDirs: profRes.dirs || [],
    forbiddenPaths: config.forbiddenPaths || [],
  });
  if (!forbiddenCheck.ok) {
    return { ok: false, exitCode: 1, warnings, errors: forbiddenCheck.errors };
  }

  const seenCanonical = new Set([safeCanonicalPath(invRoot)]);
  const resolvedAddDirs = [];

  for (const dir of profRes.dirs || []) {
    if (!isExistingDirectory(dir)) {
      warnings.push(`OPTIONAL_DIR_MISSING:${dir}`);
      continue;
    }
    const canonical = safeCanonicalPath(dir);
    if (seenCanonical.has(canonical)) {
      continue;
    }
    seenCanonical.add(canonical);
    resolvedAddDirs.push(dir);
  }

  let instructionText = null;
  let usedInstructionFile = null;
  if (includeInstruction && config.instructionFile) {
    if (fs.existsSync(config.instructionFile)) {
      const content = fs.readFileSync(config.instructionFile, 'utf8').trim();
      if (content.length > 0) {
        instructionText = content;
        usedInstructionFile = config.instructionFile;
      } else {
        warnings.push(`INSTRUCTION_FILE_EMPTY:${config.instructionFile}`);
      }
    } else {
      warnings.push(`INSTRUCTION_FILE_MISSING:${config.instructionFile}`);
    }
  }

  const args = [];
  for (const dir of resolvedAddDirs) {
    args.push('--add-dir', dir);
  }
  if (instructionText) {
    args.push('--prompt-interactive', instructionText);
  }
  args.push(...extraAgyArgs);

  const sessionEnv = {
    AMBIENTE_SESSION: '1',
    EH_SESSION_SCOPE: 'ambiente',
    AMBIENTE_ALLOWED_WORKSPACES: JSON.stringify(resolvedAddDirs),
  };

  return {
    ok: true,
    exitCode: 0,
    cwd: invRoot,
    command: agyRes.path,
    args,
    resolvedAddDirs,
    sessionEnv,
    referenceFiles: config.referenceFiles || [],
    instructionFile: usedInstructionFile,
    warnings,
    errors: [],
  };
}

/**
 * Monta o plano de encaminhamento para `exec`, `historico`, `privado` ou subcomandos legados.
 *
 * @param {{
 *   action: 'exec'|'historico'|'privado'|'legacy',
 *   forwardArgs?: string[],
 *   config: object,
 *   nodeExecPath?: string,
 *   cwd?: string,
 * }} options
 * @returns {{
 *   ok: boolean,
 *   exitCode: number,
 *   command?: string,
 *   args?: string[],
 *   cwd?: string,
 *   targetScript?: string,
 *   warnings: string[],
 *   errors: string[],
 * }}
 */
export function buildForwardPlan({
  action,
  forwardArgs = [],
  config,
  nodeExecPath = process.execPath,
  cwd = process.cwd(),
}) {
  let targetScript;
  if (action === 'exec') {
    targetScript = path.join(config.investigationExecuteRoot, 'bin', 'dev-base.mjs');
  } else if (action === 'historico') {
    targetScript = path.join(config.investigationExecuteRoot, 'bin', 'eh-inspect.mjs');
  } else {
    targetScript = config.privateCliPath;
  }

  if (!fs.existsSync(targetScript)) {
    return {
      ok: false,
      exitCode: 1,
      warnings: [],
      errors: [`FORWARD_TARGET_NOT_FOUND:${targetScript}`],
    };
  }

  return {
    ok: true,
    exitCode: 0,
    command: nodeExecPath,
    args: [targetScript, ...forwardArgs],
    cwd,
    targetScript,
    warnings: [],
    errors: [],
  };
}

/**
 * Formata um resumo curto dos caminhos disponíveis na sessão `ambiente`.
 *
 * @param {ReturnType<typeof buildSessionPlan>} plan
 * @returns {string}
 */
export function formatSessionSummary(plan) {
  const lines = [
    `ambiente -> raiz: ${plan.cwd}`,
    `diretorios adicionados (${plan.resolvedAddDirs?.length || 0}):`,
  ];
  for (const dir of plan.resolvedAddDirs || []) {
    lines.push(`  + ${dir}`);
  }
  if (plan.referenceFiles && plan.referenceFiles.length > 0) {
    lines.push(`referencias explicitas: ${plan.referenceFiles.join(', ')}`);
  }
  if (plan.instructionFile) {
    lines.push(`instrucao inicial: ${plan.instructionFile}`);
  }
  for (const warning of plan.warnings || []) {
    lines.push(`[aviso] ${warning}`);
  }
  return `${lines.join('\n')}\n`;
}
