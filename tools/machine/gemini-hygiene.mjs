/**
 * @fileoverview Auditoria sanitizada de higiene e segurança em `~/.gemini/` e shell rc (`gemini-hygiene.mjs`).
 *
 * Nunca ecoa valores de credenciais, tokens ou linhas completas contendo segredos.
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const SENSITIVE_PATTERN_RE = /(?:ghp_[a-zA-Z0-9]{10,}|github_pat_[a-zA-Z0-9_]{10,}|npm_[a-zA-Z0-9]{10,}|sk-[a-zA-Z0-9]{10,}|Bearer\s+[a-zA-Z0-9._-]{10,}|password=|token=|secret=)/i;

function getPosixMode(filePath) {
  try {
    const st = fs.statSync(filePath);
    return st.mode & 0o777;
  } catch {
    return null;
  }
}

export function auditGeminiHygiene(options = {}) {
  const home = options.homeDir || os.homedir();
  const geminiDir = options.geminiDir || path.join(home, '.gemini');
  const shellRcPaths = options.shellRcPaths || [
    path.join(home, '.zshrc'),
    path.join(home, '.bashrc'),
  ];

  const findings = [];

  if (fs.existsSync(geminiDir)) {
    const sensitiveFiles = [
      { rel: 'config/mcp_config.json', expectedMaxMode: 0o600 },
      { rel: 'oauth_creds.json', expectedMaxMode: 0o600 },
    ];
    for (const sf of sensitiveFiles) {
      const full = path.join(geminiDir, sf.rel);
      if (fs.existsSync(full)) {
        const mode = getPosixMode(full);
        if (mode !== null && (mode & 0o077) !== 0) {
          findings.push({
            id: 'INSECURE_FILE_PERMISSIONS',
            severity: 'warn',
            target: sf.rel,
            mode: `0${mode.toString(8)}`,
          });
        }
      }
    }

    // Verifica settings.json de antigravity-cli (sem vazar valores)
    const cliSettingsPath = path.join(geminiDir, 'antigravity-cli', 'settings.json');
    if (fs.existsSync(cliSettingsPath)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(cliSettingsPath, 'utf8'));
        const allowList = parsed?.permissions?.allow || [];
        let sensitiveAllowCount = 0;
        if (Array.isArray(allowList)) {
          for (const entry of allowList) {
            if (typeof entry === 'string' && SENSITIVE_PATTERN_RE.test(entry)) {
              sensitiveAllowCount += 1;
            }
          }
        }
        if (sensitiveAllowCount > 0) {
          findings.push({
            id: 'SENSITIVE_ENTRIES_IN_ALLOW_LIST',
            severity: 'error',
            count: sensitiveAllowCount,
          });
        }

        const trusted = parsed?.trustedWorkspaces || parsed?.security?.trustedWorkspaces || [];
        if (Array.isArray(trusted)) {
          let homeTrusted = false;
          let missingCount = 0;
          for (const ws of trusted) {
            const wsPath = typeof ws === 'string' ? ws : ws?.path;
            if (!wsPath) continue;
            if (path.resolve(wsPath) === path.resolve(home)) homeTrusted = true;
            if (!fs.existsSync(wsPath)) missingCount += 1;
          }
          if (homeTrusted) {
            findings.push({ id: 'HOME_IN_TRUSTED_WORKSPACES', severity: 'warn' });
          }
          if (missingCount > 0) {
            findings.push({ id: 'MISSING_TRUSTED_WORKSPACES', severity: 'info', count: missingCount });
          }
        }
      } catch {
        findings.push({ id: 'INVALID_CLI_SETTINGS_JSON', severity: 'warn' });
      }
    }

    // Contagem de arquivos .bak / .backup-*
    let backupCount = 0;
    for (const name of fs.readdirSync(geminiDir)) {
      if (name.includes('.bak') || name.includes('.backup-')) {
        backupCount += 1;
      }
    }
    if (backupCount > 0) {
      findings.push({ id: 'BACKUP_FILES_IN_GEMINI_DIR', severity: 'info', count: backupCount });
    }
  }

  // Checa flag de bypass em shell rc sem ecoar conteúdo
  for (const rcPath of shellRcPaths) {
    if (!fs.existsSync(rcPath)) continue;
    const raw = fs.readFileSync(rcPath, 'utf8');
    if (raw.includes('--dangerously-skip-permissions')) {
      findings.push({
        id: 'BYPASS_FLAG_IN_SHELL_RC',
        severity: 'warn',
        file: path.basename(rcPath),
      });
    }
  }

  return {
    geminiDirExists: fs.existsSync(geminiDir),
    findings,
  };
}
