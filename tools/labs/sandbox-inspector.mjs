/**
 * @fileoverview Inspeção unilateral somente leitura Host -> SBX (`tools/labs/sandbox-inspector.mjs`, W1-D5).
 *
 * Captura estado Git de `/workspace/repos/*`, saúde dos runtimes e resumo da última sessão
 * do agente dentro da sandbox SBX, sanitizando valores e gravando relatório opcional em `reports/`.
 */

import fs from 'node:fs';
import path from 'node:path';
import { sanitizeValue } from '../execution-history/index.mjs';
import { assertConfinedPath, writeFileAtomic } from '../platform/index.mjs';

const INSPECT_SCRIPT = [
  'echo "__SEC_REPOS__"',
  'if [ -d /workspace/repos ]; then',
  '  for d in /workspace/repos/*; do',
  '    [ -d "$d/.git" ] || continue',
  '    name=$(basename "$d")',
  '    branch=$(git -C "$d" rev-parse --abbrev-ref HEAD 2>/dev/null || echo "detached")',
  '    head=$(git -C "$d" rev-parse --short HEAD 2>/dev/null || echo "none")',
  '    porcelain=$(git -C "$d" status --porcelain 2>/dev/null || true)',
  '    dirty=0; [ -n "$porcelain" ] && dirty=1',
  '    commits=$(git -C "$d" log -n 3 --oneline 2>/dev/null | tr "\\n" "|" || true)',
  '    printf "REPO\\t%s\\t%s\\t%s\\t%s\\t%s\\n" "$name" "$branch" "$head" "$dirty" "$commits"',
  '  done',
  'fi',
  'echo "__SEC_RUNTIMES__"',
  'for bin in node npm git python3 go rustc shellcheck docker; do',
  '  if command -v "$bin" >/dev/null 2>&1; then',
  '    ver=$("$bin" --version 2>/dev/null | head -n 1 || echo "present")',
  '    printf "RT\\t%s\\t1\\t%s\\n" "$bin" "$ver"',
  '  else',
  '    printf "RT\\t%s\\t0\\tmissing\\n" "$bin"',
  '  fi',
  'done',
  'printf "PATH_SBX\\t%s\\n" "$PATH"',
  'echo "__SEC_AGENT__"',
  'for candidate in /workspace/records/execution-history /workspace/records/ambiente "$HOME/.gemini/antigravity-cli/brain"; do',
  '  if [ -d "$candidate" ]; then',
  '    latest=$(ls -1t "$candidate" 2>/dev/null | head -n 1 || true)',
  '    [ -n "$latest" ] && printf "SESSION_DIR\\t%s\\t%s\\n" "$candidate" "$latest"',
  '  fi',
  'done',
  'if [ -f "$HOME/.gemini/antigravity-cli/history.jsonl" ]; then',
  '  tail -n 5 "$HOME/.gemini/antigravity-cli/history.jsonl" 2>/dev/null | while IFS= read -r hline; do',
  '    [ -n "$hline" ] && printf "AGENT_HIST\\t%s\\n" "$(printf "%s" "$hline" | tr "\\t\\r\\n" "   " | cut -c1-200)"',
  '  done',
  'fi',
  'for logf in /tmp/agent-*.log; do',
  '  [ -f "$logf" ] || continue',
  '  printf "AGENT_LOG\\t%s\\t%s\\n" "$logf" "$(wc -l < "$logf" 2>/dev/null || echo 0)"',
  'done',
].join('\n');

function parseInspectStdout(stdout) {
  const repos = [];
  const runtimes = {};
  let sandboxPath = '';
  const sessionDirs = [];
  const agentLogs = [];
  const recentHistory = [];

  let section = '';
  for (const rawLine of String(stdout || '').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    if (line === '__SEC_REPOS__') {
      section = 'repos';
      continue;
    }
    if (line === '__SEC_RUNTIMES__') {
      section = 'runtimes';
      continue;
    }
    if (line === '__SEC_AGENT__') {
      section = 'agent';
      continue;
    }

    const parts = line.split('\t');
    if (section === 'repos' && parts[0] === 'REPO') {
      repos.push({
        repo: parts[1] || 'unknown',
        branch: parts[2] || 'unknown',
        head: parts[3] || 'none',
        dirty: parts[4] === '1',
        recentCommits: (parts[5] || '').split('|').filter(Boolean),
      });
    } else if (section === 'runtimes' && parts[0] === 'RT') {
      runtimes[parts[1]] = {
        present: parts[2] === '1',
        version: parts[3] || 'unknown',
      };
    } else if (section === 'runtimes' && parts[0] === 'PATH_SBX') {
      sandboxPath = parts[1] || '';
    } else if (section === 'agent' && parts[0] === 'SESSION_DIR') {
      sessionDirs.push({ dir: parts[1], latestEntry: parts[2] });
    } else if (section === 'agent' && parts[0] === 'AGENT_LOG') {
      agentLogs.push({ file: parts[1], lines: Number(parts[2] || 0) });
    } else if (section === 'agent' && parts[0] === 'AGENT_HIST') {
      recentHistory.push(parts.slice(1).join(' '));
    }
  }

  return {
    repos,
    runtimeHealth: {
      runtimes,
      hasSandboxBinInPath: sandboxPath.includes('/workspace/.sandbox-bin'),
      hasLocalBinInPath: sandboxPath.includes('.local/bin'),
    },
    latestAgentSession: {
      sessionDirs,
      agentLogs,
      recentHistory,
      hasRecordedSession: sessionDirs.length > 0 || agentLogs.length > 0 || recentHistory.length > 0,
    },
  };
}

function renderInspectMarkdown(report) {
  const lines = [
    `# Inspeção Unilateral Host -> SBX (\`${report.labId}\`)`,
    '',
    `- **Capturado em:** \`${report.capturedAt}\``,
    `- **Status:** \`${report.status}\``,
    '',
    '## Repositórios (`/workspace/repos/*`)',
    '',
  ];

  if (report.repos.length === 0) {
    lines.push('- Nenhum repositório Git detectado em `/workspace/repos/*`.', '');
  } else {
    for (const r of report.repos) {
      lines.push(`- \`${r.repo}\`: branch \`${r.branch}\` @ \`${r.head}\` (dirty: \`${r.dirty}\`)`);
    }
    lines.push('');
  }

  lines.push('## Saúde dos Runtimes', '');
  for (const [name, info] of Object.entries(report.runtimeHealth.runtimes || {})) {
    lines.push(`- \`${name}\`: ${info.present ? `OK (${info.version})` : 'AUSENTE'}`);
  }
  lines.push('');
  lines.push('## Última Sessão do Agente na Sandbox', '');
  lines.push(`- **Sessão detectada:** \`${report.latestAgentSession.hasRecordedSession}\``);
  for (const s of report.latestAgentSession.sessionDirs || []) {
    lines.push(`- \`${s.dir}\`: \`${s.latestEntry}\``);
  }
  for (const l of report.latestAgentSession.agentLogs || []) {
    lines.push(`- \`${l.file}\` (${l.lines} linhas)`);
  }
  for (const h of report.latestAgentSession.recentHistory || []) {
    lines.push(`- history: \`${h}\``);
  }
  lines.push('');
  return lines.join('\n');
}

/**
 * Executa inspeção unilateral somente leitura do contexto interno da sandbox SBX.
 *
 * @param {{ labId: string, backend: object, reportRoot?: string|null, writeReport?: boolean }} options Parâmetros da inspeção.
 * @returns {object} Contexto sanitizado da sandbox e caminhos dos relatórios se gravados.
 */
export function inspectSandboxContext({ labId, backend, reportRoot = null, writeReport = false }) {
  if (!labId || !backend || typeof backend.exec !== 'function') {
    return {
      ok: false,
      status: 'BLOCKED',
      readOnly: true,
      errors: ['SANDBOX_BACKEND_EXEC_UNAVAILABLE'],
    };
  }

  const execRes = backend.exec(labId, ['sh', '-lc', INSPECT_SCRIPT]);
  if (!execRes.ok) {
    return {
      ok: false,
      status: 'FAIL',
      readOnly: true,
      labId,
      errors: [execRes.stderr || execRes.error || `INSPECT_EXEC_FAILED:${execRes.exitCode}`],
    };
  }

  const parsed = parseInspectStdout(execRes.stdout);
  const sanitized = sanitizeValue(
    {
      ok: true,
      status: 'PASS',
      readOnly: true,
      isolatedFromHostRepo: true,
      labId,
      capturedAt: new Date().toISOString(),
      ...parsed,
    },
    { profile: 'external' },
  ).sanitized;

  let writtenReports = null;
  if (writeReport && reportRoot) {
    const resolvedRoot = path.resolve(reportRoot);
    fs.mkdirSync(resolvedRoot, { recursive: true, mode: 0o700 });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const jsonFile = assertConfinedPath(resolvedRoot, `inspect-${stamp}.json`);
    const mdFile = assertConfinedPath(resolvedRoot, 'inspect-latest.md');
    writeFileAtomic(jsonFile, `${JSON.stringify(sanitized, null, 2)}\n`);
    writeFileAtomic(mdFile, renderInspectMarkdown(sanitized));
    writtenReports = { json: jsonFile, markdown: mdFile };
  }

  return {
    ...sanitized,
    writtenReports,
  };
}
