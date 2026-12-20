# Fontes Técnicas Consultadas

> Data de revisão: `2026-12-20`. Este registro distingue comportamento documentado oficialmente, comportamento demonstrado por testes locais, convenção do projeto e proposta arquitetural.

## 1. Node.js v24.x (`v24.18.0` observado localmente)
- **API & ECMAScript Modules**: `https://nodejs.org/docs/latest-v24.x/api/` e `https://nodejs.org/docs/latest-v24.x/api/esm.html` — Base para `type: "module"`, resolução ESM explícita e `import.meta.url`. *(Documentado oficialmente + validado por testes)*
- **MDN JavaScript Modules**: `https://developer.mozilla.org/en-US/docs/Web/JavaScript/Guide/Modules` — Semântica de `import`, `export` e `import()`. *(Documentado oficialmente)*
- **Test Runner (`node:test`)**: `https://nodejs.org/docs/latest-v24.x/api/test.html` — Base de todas as suítes `tests/*/*.test.mjs`. *(Documentado oficialmente + validado por testes)*
- **File System (`node:fs`)**: `https://nodejs.org/docs/latest-v24.x/api/fs.html` — Base de `renameSync`, `fsyncSync`, `realpathSync`, `lstatSync`. *(Documentado oficialmente + validado por testes)*
- **Child Process (`node:child_process`)**: `https://nodejs.org/docs/latest-v24.x/api/child_process.html` — Uso de `spawnSync(cmd, argsArray)` sem shell para mitigar injeção de comandos. *(Documentado oficialmente)*

## 2. TypeScript & JSDoc
- **TypeScript Docs, Modules Reference, JSDoc Supported Types & TSConfig**: `https://www.typescriptlang.org/docs/`, `https://www.typescriptlang.org/docs/handbook/modules/reference.html`, `https://www.typescriptlang.org/docs/handbook/jsdoc-supported-types.html`, `https://www.typescriptlang.org/tsconfig/` — Fundamenta `module: "NodeNext"`, `moduleResolution: "NodeNext"`, `allowJs`, `noEmit`, contratos JSDoc e resolução de aliases `paths` no `fma-verifier.mjs`. *(Documentado oficialmente; `tsc` não instalado neste host)*

## 3. Docker & Docker Sandboxes
- **Docker Docs, Best Practices & Compose**: `https://docs.docker.com/`, `https://docs.docker.com/build/building/best-practices/`, `https://docs.docker.com/reference/compose-file/`, `https://docs.docker.com/reference/cli/docker/compose/config/` — Fundamenta `Dockerfile.example` multi-stage não-root, `.dockerignore` e validação `docker compose config --quiet` (Docker `29.9.3` observado localmente). *(Documentado oficialmente + validado localmente)*
- **Docker Sandboxes (`sbx`)**: `https://docs.docker.com/sandboxes/`, `https://docs.docker.com/sandboxes-cli/install/`, `https://docs.docker.com/sandboxes-cli/configuration/environment-files/` — `sbx env plan` (incluindo `--clone`) é documentado pela Docker como recurso **experimental** de pré-visualização/planejamento. Validado localmente em `sbx v0.57.0`. *(Documentado oficialmente + validado com `sbx env plan`)*

## 4. Linux, POSIX & XDG
- **XDG Base Directory Specification**: `https://specifications.freedesktop.org/basedir/latest/` — Fundamenta `resolveXdgDirs()`. *(Documentado oficialmente + validado por testes)*
- **Linux man-pages (`fsync(2)`, `rename(2)`)**: `https://man7.org/linux/man-pages/` — Fundamenta a distinção explícita entre atomicidade de `renameSync` e durabilidade via `fsyncSync`. *(Documentado oficialmente)*

## 5. Git, GitHub & Documentação Diátaxis
- **Git Documentation**: `https://git-scm.com/docs` — Base para resolução de worktrees (`--git-path info/exclude`), checagem com `-z` (NUL-delimited), `check-ignore -v --no-index` e isolamento de `core.excludesFile=/dev/null`. *(Documentado oficialmente + validado por testes)*
- **GitHub Docs & Actions (`actions/checkout`, `actions/setup-node`)**: `https://docs.github.com/`, `https://github.com/actions/checkout`, `https://github.com/actions/setup-node` — Fundamenta `permissions: { contents: read }`, pinning por SHA completo e `fetch-depth: 0` para auditoria real de histórico. *(Documentado oficialmente)*
- **Diátaxis Framework**: `https://diataxis.fr/` — Fundamenta a separação entre `tutorials/`, `how-to/`, `reference/` e `explanation/`. *(Documentado oficialmente)*

## 6. FMA & Ferramentas Auxiliares
- **Proposta FMA do Autor**: `https://joaovitordantas.com.br/posts/feature-modular-architecture-uma-proposta-de-organizacao-modular-de-software` — Base conceitual autoral da Feature-Modular Architecture. *(Proposta arquitetural autoral)*
- **ShellCheck (`0.11.0` observado), Gitleaks, Dependency Cruiser, ESLint, Hadolint, Stryker**: Avaliados na [ADR-002](../adr/ADR-002-fma-verifier-and-dev-tooling.md). ShellCheck integrado opcionalmente e executado no ambiente atual; Gitleaks e TypeScript integrados opcionalmente (`NOT_RUN` quando ausentes).
