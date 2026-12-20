# ExecutionInvestigation (`dev-base`)

> [Versão em Português (README.md)](README.md) | [Documentation Index (docs/README.md)](docs/README.md)

Deterministic, portable, pure **Node.js ESM (`>=24.0.0`, zero external runtime dependencies)** engineering toolkit for technical investigation, Linux environment diagnostics, project catalog management, Execution History tracking, architectural validation (FMA), and composable project bootstrapping via Starter Kit.

- **Official repository:** `https://github.com/Joao147258/ExecutionInvestigation`
- **Package (`package.json`):** `execution-investigation` (`0.4.0`)
- **CLIs:** `dev-base` (`bin/dev-base.mjs`) and `eh-inspect` (`bin/eh-inspect.mjs`)
- **License:** pending maintainer decision (no `LICENSE` file has been added yet).

## What It Is (and Is Not)

`ExecutionInvestigation` provides deterministic CLI tools, architectural boundary checks, quality gates, and a composable Starter Kit to support both human engineers and AI agents.

- It is **not** an application framework, an AI agent, or a runtime dependency of consumer applications.
- It does **not** force consumer projects to adopt FMA or replace their native development workflows.
- Read-only investigation commands (`machine`, `projects`, `eh-inspect`, `investigate collect`) never mutate target workspaces; `investigate collect` enforces external output confinement outside the investigated workspace.

## Quick Start

```bash
git clone https://github.com/Joao147258/ExecutionInvestigation.git
cd ExecutionInvestigation

node scripts/build-starter-kit.mjs
node scripts/verify-all.mjs --target . --profile fast
node scripts/verify-all.mjs --target . --profile full
node --test tests/*/*.test.mjs
```

## Documentation

Full documentation follows Diátaxis + Architecture + Validation under [docs/README.md](docs/README.md):
- Architecture & 7 Conceptual Layers: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), [docs/architecture/conceptual-layers.md](docs/architecture/conceptual-layers.md)
- Feature-Modular Architecture (FMA): [docs/explanation/fma.md](docs/explanation/fma.md)
- CLI Contracts & Quality Gates: [docs/reference/cli-contracts.md](docs/reference/cli-contracts.md), [docs/how-to/quality-gates.md](docs/how-to/quality-gates.md)
- Validation Strategy: [docs/validation/validation-strategy.md](docs/validation/validation-strategy.md)
