# Fontes Técnicas Consultadas

> Data de consulta: `2026-12-20`. Este registro distingue comportamento documentado oficialmente, comportamento demonstrado por testes locais, convenção do projeto e proposta arquitetural.

## 1. Node.js v24.x (`v24.18.0` observado localmente)
- **ECMAScript Modules**: `https://nodejs.org/download/release/latest-v24.x/docs/api/esm.html` — Base para `type: "module"`, resolução ESM explícita e `import.meta.url`. *(Documentado oficialmente + validado por testes)*
- **TypeScript no Node.js**: `https://nodejs.org/download/release/latest-v24.x/docs/api/typescript.html` — Remoção de tipos não executa type-checking nem lê `tsconfig.json`; fundamenta manter `.mjs` no núcleo e `tsconfig.json` (`allowJs`, `checkJs`, `noEmit`) como verificação auxiliar. *(Documentado oficialmente)*
- **Test Runner (`node:test`)**: `https://nodejs.org/download/release/latest-v24.x/docs/api/test.html` — Base de todas as suítes `tests/*/*.test.mjs`. *(Documentado oficialmente + validado por testes)*
- **File System (`node:fs`)**: `https://nodejs.org/download/release/latest-v24.x/docs/api/fs.html` — Base de `renameSync`, `fsyncSync`, `realpathSync`, `lstatSync`. *(Documentado oficialmente + validado por testes)*
- **Child Process (`node:child_process`)**: `https://nodejs.org/download/release/latest-v24.x/docs/api/child_process.html` — Uso de `spawnSync(cmd, argsArray)` sem shell para mitigar injeção de comandos. *(Documentado oficialmente)*

## 2. TypeScript & JSDoc
- **Modules Reference & JSDoc Supported Types & TSConfig**: `https://www.typescriptlang.org/docs/handbook/modules/reference.html`, `https://www.typescriptlang.org/docs/handbook/jsdoc-supported-types.html`, `https://www.typescriptlang.org/tsconfig/` — Fundamenta `module: "NodeNext"`, `moduleResolution: "NodeNext"`, `allowJs`, `checkJs`, `noEmit` e resolução de aliases `paths` no `fma-verifier.mjs`. *(Documentado oficialmente)*

## 3. Docker & Sandboxes
- **Build Best Practices / Multi-stage / Secrets**: `https://docs.docker.com/build/building/best-practices/`, `https://docs.docker.com/build/building/multi-stage/`, `https://docs.docker.com/build/building/secrets/` — Fundamenta `Dockerfile.example` multi-stage, usuário não-root e `.dockerignore`. *(Documentado oficialmente)*
- **Docker Compose Config**: `https://docs.docker.com/reference/cli/docker/compose/config/` — Validação `docker compose -f compose.yaml config --quiet` executada em Compose v5.8.1. *(Validado por execução local)*
- **Docker Sandboxes (`sbx`)**: `https://docs.docker.com/sandboxes/`, `https://docs.docker.com/sandboxes-cli/install/`, `https://docs.docker.com/sandboxes-cli/configuration/environment-files/`, `https://docs.docker.com/sandboxes-cli/agents/shell/`, `https://docs.docker.com/sandboxes/kits/`, `https://docs.docker.com/sandboxes/security/` — Separação entre container convencional e sandbox de agente, `sbxenv.yaml`, perfil `agent: shell`, kits e validação local em `sbx v0.57.0`. *(Documentado oficialmente + validado com `sbx env plan`)*

## 4. Linux & POSIX
- **XDG Base Directory Specification**: `https://specifications.freedesktop.org/basedir/latest/` — Fundamenta `resolveXdgDirs()` (`XDG_CONFIG_HOME`, `XDG_STATE_HOME`, `XDG_DATA_HOME`, `XDG_CACHE_HOME`). *(Documentado oficialmente + validado por testes)*
- **`fsync(2)` e `rename(2)`**: `https://man7.org/linux/man-pages/man2/fsync.2.html`, `https://man7.org/linux/man-pages/man2/rename.2.html` — Fundamenta a distinção explícita entre atomicidade de `renameSync` e durabilidade via `fsyncSync`. *(Documentado oficialmente)*

## 5. Segurança & GitHub Actions
- **Secure Use of GitHub Actions**: `https://docs.github.com/en/actions/reference/security/secure-use` — Fundamenta `permissions: { contents: read }`, actions fixadas por SHA-1 de 40 caracteres e proteção contra PRs de forks. *(Documentado oficialmente)*

## 6. Git, Exclusões e Política de Versionamento
- **Git Documentation (`gitignore`, `git-check-ignore`, `git-ls-files`, `git-rev-parse`)**: `https://git-scm.com/docs/gitignore`, `https://git-scm.com/docs/git-check-ignore`, `https://git-scm.com/docs/git-ls-files`, `https://git-scm.com/docs/git-rev-parse` — Base para resolução de worktrees (`--git-path info/exclude`), checagem com `-z` (NUL-delimited), `check-ignore -v --no-index` e isolamento de `core.excludesFile=/dev/null`. *(Documentado oficialmente + validado por testes)*
- **GitHub Docs — Ignoring files**: `https://docs.github.com/en/get-started/git-basics/ignoring-files` — Separação entre `.gitignore`, `.git/info/exclude` e exclusões globais, e tratamento de arquivos previamente rastreados. *(Documentado oficialmente)*

## 7. FMA & Ferramentas Auxiliares
- **Proposta FMA do Autor**: `https://joaovitordantas.com.br/posts/feature-modular-architecture-uma-proposta-de-organizacao-modular-de-software` — Base conceitual da Feature-Modular Architecture. *(Proposta arquitetural autoral)*
- **Dependency Cruiser, ESLint, ShellCheck, Hadolint, Gitleaks, Stryker**: Avaliados na [ADR-002](../adr/ADR-002-fma-verifier-and-dev-tooling.md). *(Convenção do projeto)*
