#!/usr/bin/env node
/**
 * @fileoverview Entrypoint do launcher e dispatcher `ambiente` (`bin/ambiente-launcher.mjs`).
 */

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  buildForwardPlan,
  buildSessionPlan,
  formatSessionSummary,
  loadLauncherConfig,
  parseDispatcherArgs,
} from '../tools/launcher/index.mjs';

function printHelp() {
  process.stdout.write(`ambiente — Launcher e Dispatcher do Ecossistema

Uso:
  ambiente [--config <arquivo>] [--profile <nome>] [--dry-run] [--no-instruction] [-- <args-agy...>]
  ambiente exec <argumentos...>       Encaminha para bin/dev-base.mjs
  ambiente historico <argumentos...>  Encaminha para bin/eh-inspect.mjs
  ambiente privado <argumentos...>    Encaminha para a CLI privada (~/.ambiente/bin/ambiente.mjs)
  ambiente <subcomando-legado...>     Preserva encaminhamento para a CLI privada durante a transicao

Opcoes do launcher (devem vir antes do subcomando):
  --config <arquivo>   Usa manifesto de launcher alternativo (padrao: $AMBIENTE_LAUNCHER_CONFIG ou ~/.ambiente/config/launcher.json)
  --profile <nome>     Seleciona perfil explicito de diretorios (padrao: default/minimal)
  --dry-run            Exibe o plano resolvido em JSON sem iniciar processos
  --no-instruction     Nao envia --prompt-interactive na abertura da sessao
  -h, --help           Exibe esta ajuda
`);
}

function exitWithChildResult(res) {
  if (res.error) {
    process.stderr.write(`[erro] Falha ao iniciar processo: ${res.error.message}\n`);
    process.exitCode = 1;
    return;
  }
  if (typeof res.status === 'number') {
    process.exitCode = res.status;
    return;
  }
  if (res.signal) {
    process.exitCode = 1;
    return;
  }
  process.exitCode = 1;
}

function main() {
  const parsed = parseDispatcherArgs(process.argv.slice(2));
  if (!parsed.ok) {
    process.stderr.write(`[erro] Argumentos invalidos: ${parsed.errors.join(', ')}\n`);
    process.exitCode = 2;
    return;
  }

  if (parsed.action === 'help') {
    printHelp();
    process.exitCode = 0;
    return;
  }

  const cfgRes = loadLauncherConfig({ configPath: parsed.configPath });
  if (!cfgRes.ok || !cfgRes.config) {
    process.stderr.write(`[erro] Configuracao do launcher indisponivel (${cfgRes.configPath}): ${cfgRes.errors.join(', ')}\n`);
    process.exitCode = 1;
    return;
  }

  if (parsed.action === 'session') {
    const plan = buildSessionPlan({
      config: cfgRes.config,
      profile: parsed.profile,
      extraAgyArgs: parsed.extraAgyArgs,
      includeInstruction: parsed.includeInstruction,
    });
    if (!plan.ok) {
      process.stderr.write(`[erro] Nao foi possivel iniciar sessao ambiente: ${plan.errors.join(', ')}\n`);
      process.exitCode = plan.exitCode;
      return;
    }

    if (parsed.dryRun) {
      process.stdout.write(`${JSON.stringify({ mode: 'session', configPath: cfgRes.configPath, ...plan }, null, 2)}\n`);
      process.exitCode = 0;
      return;
    }

    process.stderr.write(formatSessionSummary(plan));
    const res = spawnSync(plan.command, plan.args, {
      cwd: plan.cwd,
      stdio: 'inherit',
      env: { ...process.env, ...(plan.sessionEnv || {}) },
    });
    exitWithChildResult(res);
    return;
  }

  const fwdPlan = buildForwardPlan({
    action: parsed.action,
    forwardArgs: parsed.forwardArgs,
    config: cfgRes.config,
  });
  if (!fwdPlan.ok) {
    process.stderr.write(`[erro] Destino de encaminhamento indisponivel: ${fwdPlan.errors.join(', ')}\n`);
    process.exitCode = fwdPlan.exitCode;
    return;
  }

  if (parsed.dryRun) {
    process.stdout.write(`${JSON.stringify({ mode: parsed.action, configPath: cfgRes.configPath, ...fwdPlan }, null, 2)}\n`);
    process.exitCode = 0;
    return;
  }

  const res = spawnSync(fwdPlan.command, fwdPlan.args, { cwd: fwdPlan.cwd, stdio: 'inherit' });
  exitWithChildResult(res);
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url))) {
  main();
}
