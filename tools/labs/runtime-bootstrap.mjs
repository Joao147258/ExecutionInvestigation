/**
 * @fileoverview Bootstrap declarativo de runtime orientado a projeto para laboratórios SBX (`tools/labs/runtime-bootstrap.mjs`, W1-D4).
 *
 * Opera de forma idempotente, proxy-safe (HTTPS user-space em `$HOME/.local` ou `/workspace/.sandbox-bin`)
 * e sem depender de `apt-get` ou `deb.debian.org`.
 */

import fs from 'node:fs';
import path from 'node:path';
import { safeRealpath } from '../platform/index.mjs';

const PERSONAL_PATH_PATTERN = /(?:\/home\/[a-zA-Z0-9._-]+\/|\/Users\/[a-zA-Z0-9._-]+\/|C:\\Users\\)/;
const SHELL_META_PATTERN = /[;&|`$<>]/;
const FORBIDDEN_APT_PATTERN = /\b(apt-get|apt|deb\.debian\.org)\b/i;

const DEFAULT_TOOL_CATALOG = {
  node: {
    strategy: 'https-tarball',
    defaultVersion: '24.18.0',
    checkCommand: 'command -v node >/dev/null 2>&1',
    buildInstallCommand: (version) =>
      [
        'arch=$(uname -m)',
        'case "$arch" in x86_64) narch=x64;; aarch64|arm64) narch=arm64;; *) echo "UNSUPPORTED_ARCH:$arch" >&2; exit 2;; esac',
        'tmp=$(mktemp -d)',
        `curl -fsSL "https://nodejs.org/dist/v${version}/node-v${version}-linux-\${narch}.tar.gz" -o "$tmp/node.tar.gz"`,
        `curl -fsSL "https://nodejs.org/dist/v${version}/SHASUMS256.txt" -o "$tmp/SHASUMS256.txt"`,
        `(cd "$tmp" && grep " node-v${version}-linux-\${narch}.tar.gz$" SHASUMS256.txt | sed "s/ node-v${version}-linux-\${narch}.tar.gz$/ node.tar.gz/" | sha256sum -c -)`,
        'mkdir -p "$HOME/.local" && tar -xzf "$tmp/node.tar.gz" --strip-components=1 -C "$HOME/.local"',
        'rm -rf "$tmp"',
      ].join(' && '),
  },
  shellcheck: {
    strategy: 'https-tarball',
    defaultVersion: '0.10.0',
    checkCommand: 'command -v shellcheck >/dev/null 2>&1',
    buildInstallCommand: (version) =>
      [
        'command -v xz >/dev/null 2>&1 || { echo "MISSING_XZ_FOR_SHELLCHECK" >&2; exit 2; }',
        'arch=$(uname -m)',
        'case "$arch" in x86_64|aarch64) ;; *) echo "UNSUPPORTED_ARCH:$arch" >&2; exit 2;; esac',
        'tmp=$(mktemp -d)',
        `curl -fsSL "https://github.com/koalaman/shellcheck/releases/download/v${version}/shellcheck-v${version}.linux.\${arch}.tar.xz" -o "$tmp/sc.tar.xz"`,
        `tar -xJf "$tmp/sc.tar.xz" -C "$tmp" && mkdir -p "$HOME/.local/bin" && install -m 0755 "$tmp/shellcheck-v${version}/shellcheck" "$HOME/.local/bin/shellcheck"`,
        'rm -rf "$tmp"',
      ].join(' && '),
  },
  python3: {
    strategy: 'uv',
    defaultVersion: '3.12',
    checkCommand: 'command -v python3 >/dev/null 2>&1',
    buildInstallCommand: (version) =>
      `mkdir -p "$HOME/.local/bin" && curl -fsSL https://astral.sh/uv/install.sh | env UV_INSTALL_DIR="$HOME/.local/bin" sh && "$HOME/.local/bin/uv" python install ${version}`,
  },
  uv: {
    strategy: 'uv',
    defaultVersion: 'latest',
    checkCommand: 'command -v uv >/dev/null 2>&1',
    buildInstallCommand: () =>
      'mkdir -p "$HOME/.local/bin" && curl -fsSL https://astral.sh/uv/install.sh | env UV_INSTALL_DIR="$HOME/.local/bin" sh',
  },
  go: {
    strategy: 'https-tarball',
    defaultVersion: '1.23.4',
    checkCommand: 'command -v go >/dev/null 2>&1',
    buildInstallCommand: (version) =>
      `mkdir -p "$HOME/.local/go" "$HOME/.local/bin" && curl -fsSL "https://go.dev/dl/go${version}.linux-amd64.tar.gz" | tar -xz -C "$HOME/.local" && ln -sf "$HOME/.local/go/bin/go" "$HOME/.local/bin/go"`,
  },
  rust: {
    strategy: 'rustup',
    defaultVersion: 'stable',
    checkCommand: 'command -v rustc >/dev/null 2>&1 && command -v cargo >/dev/null 2>&1',
    buildInstallCommand: (version) =>
      `curl -fsSL https://sh.rustup.rs | sh -s -- -y --default-toolchain ${version}`,
  },
  pnpm: {
    strategy: 'corepack',
    defaultVersion: 'latest',
    checkCommand: 'command -v pnpm >/dev/null 2>&1',
    buildInstallCommand: () => 'corepack enable && corepack prepare pnpm@latest --activate',
  },
};

function sanitizeVersion(version, fallback) {
  const raw = typeof version === 'string' ? version.trim() : '';
  if (!raw) return fallback;
  if (!/^[a-zA-Z0-9._-]+$/.test(raw)) return fallback;
  return raw;
}

/**
 * Inspeciona marcadores de runtime em um repositório em modo estritamente somente leitura.
 *
 * @param {{ repoDir: string }} options Diretório do repositório.
 * @returns {object} Runtimes e Dockerfile detectados.
 */
export function detectProjectRuntimes({ repoDir }) {
  const real = safeRealpath(repoDir);
  if (!real.real) {
    return {
      ok: false,
      status: 'BLOCKED',
      errors: [`REPO_DIR_NOT_FOUND:${real.status}`],
      detectedRuntimes: [],
      dockerfileTemplate: null,
    };
  }

  const root = real.real;
  const detected = [];

  const pkgPath = path.join(root, 'package.json');
  const nvmrcPath = path.join(root, '.nvmrc');
  if (fs.existsSync(pkgPath) || fs.existsSync(nvmrcPath)) {
    let version = null;
    if (fs.existsSync(nvmrcPath)) {
      version = fs.readFileSync(nvmrcPath, 'utf8').trim().replace(/^v/, '') || null;
    } else {
      try {
        const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
        const eng = pkg?.engines?.node ? String(pkg.engines.node).replace(/[^\d.]/g, '') : '';
        if (eng) version = eng;
      } catch {
        version = null;
      }
    }
    detected.push({ name: 'node', version: version || DEFAULT_TOOL_CATALOG.node.defaultVersion, marker: fs.existsSync(nvmrcPath) ? '.nvmrc' : 'package.json' });
  }

  if (fs.existsSync(path.join(root, 'pyproject.toml')) || fs.existsSync(path.join(root, 'requirements.txt'))) {
    detected.push({
      name: 'python3',
      version: DEFAULT_TOOL_CATALOG.python3.defaultVersion,
      marker: fs.existsSync(path.join(root, 'pyproject.toml')) ? 'pyproject.toml' : 'requirements.txt',
    });
  }

  if (fs.existsSync(path.join(root, 'go.mod'))) {
    const goMod = fs.readFileSync(path.join(root, 'go.mod'), 'utf8');
    const m = /^go\s+([0-9]+\.[0-9]+(?:\.[0-9]+)?)/m.exec(goMod);
    detected.push({ name: 'go', version: m ? m[1] : DEFAULT_TOOL_CATALOG.go.defaultVersion, marker: 'go.mod' });
  }

  if (fs.existsSync(path.join(root, 'Cargo.toml'))) {
    detected.push({ name: 'rust', version: 'stable', marker: 'Cargo.toml' });
  }

  let dockerfileTemplate = null;
  for (const candidate of ['Dockerfile.sandbox', 'Dockerfile']) {
    if (fs.existsSync(path.join(root, candidate))) {
      dockerfileTemplate = candidate;
      break;
    }
  }

  return {
    ok: true,
    status: 'PASS',
    repoDir: root,
    detectedRuntimes: detected,
    dockerfileTemplate,
    errors: [],
  };
}

/**
 * Valida um contrato declarativo de runtime (`runtime` em `.lab.json` ou standalone).
 * Rejeita caminhos pessoais, metacaracteres inseguros e uso de `apt-get`/`deb.debian.org` quando `proxySafe !== false`.
 *
 * @param {object} spec Especificação do contrato `runtime`.
 * @returns {{ ok: boolean, errors: string[], warnings: string[] }} Resultado da validação.
 */
export function validateRuntimeContract(spec) {
  const errors = [];
  const warnings = [];

  if (spec === undefined || spec === null) {
    return { ok: true, errors, warnings };
  }
  if (typeof spec !== 'object' || Array.isArray(spec)) {
    return { ok: false, errors: ['RUNTIME_SPEC_NOT_OBJECT'], warnings };
  }

  const proxySafe = spec.proxySafe !== false;
  const serialized = JSON.stringify(spec);
  if (PERSONAL_PATH_PATTERN.test(serialized)) {
    errors.push('PERSONAL_PATH_IN_RUNTIME_SPEC');
  }
  if (proxySafe && FORBIDDEN_APT_PATTERN.test(serialized)) {
    errors.push('FORBIDDEN_APT_OR_DEBIAN_MIRROR_IN_PROXY_SAFE_RUNTIME');
  }

  if (spec.dockerfileTemplate !== undefined) {
    const df = String(spec.dockerfileTemplate || '').trim();
    if (!df || path.isAbsolute(df) || df.includes('..') || SHELL_META_PATTERN.test(df)) {
      errors.push('UNSAFE_DOCKERFILE_TEMPLATE_PATH');
    }
  }

  if (spec.tools !== undefined) {
    if (!Array.isArray(spec.tools)) {
      errors.push('RUNTIME_TOOLS_MUST_BE_ARRAY');
    } else {
      for (const tool of spec.tools) {
        const name = typeof tool?.name === 'string' ? tool.name.trim() : '';
        if (!name || !/^[a-z0-9][a-z0-9._-]{0,31}$/.test(name)) {
          errors.push(`INVALID_RUNTIME_TOOL_NAME:${tool?.name}`);
        }
        if (tool?.version !== undefined && (typeof tool.version !== 'string' || SHELL_META_PATTERN.test(tool.version))) {
          errors.push(`UNSAFE_RUNTIME_TOOL_VERSION:${name || 'unknown'}`);
        }
        if (tool?.installCommand !== undefined) {
          const cmd = String(tool.installCommand);
          if (proxySafe && FORBIDDEN_APT_PATTERN.test(cmd)) {
            errors.push(`FORBIDDEN_APT_IN_TOOL_COMMAND:${name || 'unknown'}`);
          }
        }
      }
    }
  }

  return { ok: errors.length === 0, errors: [...new Set(errors)], warnings };
}

/**
 * Gera um plano determinístico, idempotente e proxy-safe de bootstrap de runtime para SBX (`--plan`).
 *
 * @param {{ repoDir?: string|null, runtimeSpec?: object|null, autoDetect?: boolean }} [options] Opções de planejamento.
 * @returns {object} Plano estruturado de bootstrap.
 */
export function planRuntimeBootstrap(options = {}) {
  const runtimeSpec = options.runtimeSpec && typeof options.runtimeSpec === 'object' ? options.runtimeSpec : {};
  const validation = validateRuntimeContract(runtimeSpec);
  if (!validation.ok) {
    return {
      ok: false,
      status: 'BLOCKED',
      dryRun: true,
      errors: validation.errors,
      steps: [],
      detectedRuntimes: [],
      dockerfileTemplate: null,
      proxySafe: runtimeSpec.proxySafe !== false,
      noDebianApt: true,
    };
  }

  const autoDetect = Boolean(options.autoDetect || runtimeSpec.autoDetect);
  let detectedRuntimes = [];
  let detectedDockerfile = null;
  if (autoDetect && options.repoDir) {
    const det = detectProjectRuntimes({ repoDir: options.repoDir });
    if (!det.ok) {
      return {
        ok: false,
        status: 'BLOCKED',
        dryRun: true,
        errors: det.errors,
        steps: [],
        detectedRuntimes: [],
        dockerfileTemplate: null,
        proxySafe: runtimeSpec.proxySafe !== false,
        noDebianApt: true,
      };
    }
    detectedRuntimes = det.detectedRuntimes;
    detectedDockerfile = det.dockerfileTemplate;
  }

  const desiredTools = new Map();
  for (const det of detectedRuntimes) {
    desiredTools.set(det.name, { name: det.name, version: det.version, source: 'auto-detect', required: true });
  }
  for (const t of Array.isArray(runtimeSpec.tools) ? runtimeSpec.tools : []) {
    desiredTools.set(t.name, {
      name: t.name,
      version: t.version || null,
      strategy: t.strategy || null,
      source: 'declared',
      required: t.required !== false,
    });
  }

  const steps = [];
  for (const tool of desiredTools.values()) {
    const catalogEntry = DEFAULT_TOOL_CATALOG[tool.name];
    const version = sanitizeVersion(tool.version, catalogEntry?.defaultVersion || 'latest');
    const strategy = tool.strategy || catalogEntry?.strategy || 'custom-script';
    const checkCommand = catalogEntry?.checkCommand || `command -v ${tool.name} >/dev/null 2>&1`;
    const installCommand = catalogEntry
      ? catalogEntry.buildInstallCommand(version)
      : `echo "UNSUPPORTED_RUNTIME_TOOL:${tool.name}" >&2 && exit 2`;

    steps.push({
      id: `runtime-${tool.name}`,
      tool: tool.name,
      version,
      strategy,
      source: tool.source,
      required: tool.required,
      checkCommand,
      installCommand,
      idempotent: true,
      usesApt: false,
    });
  }

  return {
    ok: true,
    status: 'PASS',
    dryRun: true,
    proxySafe: runtimeSpec.proxySafe !== false,
    noDebianApt: true,
    autoDetect,
    detectedRuntimes,
    dockerfileTemplate: runtimeSpec.dockerfileTemplate || detectedDockerfile || null,
    steps,
    errors: [],
  };
}

/**
 * Executa o plano de bootstrap de runtime dentro de uma sandbox SBX com checagem prévia de idempotência.
 *
 * @param {object} backend Backend SBX (`exec`).
 * @param {string} labId Identificador da sandbox.
 * @param {object} bootstrapPlan Plano gerado por `planRuntimeBootstrap`.
 * @param {{ dryRun?: boolean }} [options] Opções de execução.
 * @returns {object} Resultado da execução (`installed`, `alreadyPresent`, `failed`).
 */
export function executeRuntimeBootstrap(backend, labId, bootstrapPlan, options = {}) {
  if (!bootstrapPlan || !bootstrapPlan.ok) {
    return {
      ok: false,
      status: 'BLOCKED',
      errors: bootstrapPlan?.errors || ['INVALID_BOOTSTRAP_PLAN'],
      installed: [],
      alreadyPresent: [],
      failed: [],
    };
  }

  if (options.dryRun) {
    return {
      ...bootstrapPlan,
      dryRun: true,
      installed: [],
      alreadyPresent: [],
      failed: [],
    };
  }

  if (!backend || typeof backend.exec !== 'function') {
    return {
      ok: false,
      status: 'BLOCKED',
      errors: ['BACKEND_EXEC_UNAVAILABLE'],
      installed: [],
      alreadyPresent: [],
      failed: [],
    };
  }

  const installed = [];
  const alreadyPresent = [];
  const failed = [];

  for (const step of bootstrapPlan.steps || []) {
    const checkRes = backend.exec(labId, ['sh', '-lc', step.checkCommand]);
    if (checkRes.ok) {
      alreadyPresent.push(step.tool);
      continue;
    }

    const installRes = backend.exec(labId, ['sh', '-lc', step.installCommand]);
    if (installRes.ok) {
      installed.push(step.tool);
    } else {
      failed.push({
        tool: step.tool,
        exitCode: installRes.exitCode ?? 1,
        stderr: installRes.stderr || installRes.error || 'INSTALL_FAILED',
      });
    }
  }

  const ok = failed.length === 0;
  return {
    ok,
    status: ok ? 'PASS' : 'FAIL',
    dryRun: false,
    labId,
    installed,
    alreadyPresent,
    failed,
    stepsCount: (bootstrapPlan.steps || []).length,
  };
}
