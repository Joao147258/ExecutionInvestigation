# Visão Arquitetural — InvestigationExecute

O `InvestigationExecute` é uma ferramenta CLI determinística e uma base de distribuição de capacidades (Starter Kit) em **Node.js ESM puro (`>=24.0.0`)**. Sua arquitetura aplica um perfil adaptado da **Feature-Modular Architecture (FMA)** descrito em [fma.config.json](../fma.config.json) e formalizado na [ADR-001](adr/ADR-001-fma-profile-for-cli-tooling.md).

## 1. Mapa de Camadas e Responsabilidades

| Camada FMA | Caminhos | Responsabilidade | Regra de Dependência |
| :--- | :--- | :--- | :--- |
| **App (Composition Roots)** | `bin/`, `scripts/` | Parsing de CLI, orquestração de quality gates, build e instalação do Starter Kit. | Pode importar `platform` e os entrypoints públicos (`index.mjs`) das features. |
| **Platform (Transversal)** | `tools/platform/` | Utilitários técnicos sem regra de domínio: `fs-safe`, `cli-args`, `fma-verifier`, `config-verifier`, `quality-checks`. | **Nunca** importa de `tools/<feature>`, `scripts/` ou `bin/`. |
| **Features (Capacidades)** | `tools/execution-history/`, `tools/machine/`, `tools/projects/`, `tools/investigation/` | Capacidades funcionais coesas com interface pública em `index.mjs`. | Podem importar `platform` e outras features **apenas** via `index.mjs`. |

## 2. Fronteiras de Dados e Armazenamento

- **Código versionado (`bin/`, `tools/`, `scripts/`, `templates/`)**: 100% portátil, sem caminhos pessoais ou segredos.
- **Distribuição reproduzível (`dist/starter-kit/`)**: gerada por `scripts/build-starter-kit.mjs` com `distribution-manifest.json` v2.0 (SHA-256 + `scaffold` vs `managed`).
- **Dados operacionais locais (não versionados / XDG)**:
  - Catálogo de projetos: `$XDG_CONFIG_HOME/dev-base/projects.json` (padrão `~/.config/dev-base/projects.json`).
  - Backups do Starter Kit: `$XDG_STATE_HOME/dev-base/backups/<slug>/` (padrão `~/.local/state/dev-base/backups/<slug>/`).
  - Central privada do Execution History: `~/Documentos/ExecutionHistory/<directoryKey>/` (ou configurado via `EH_CENTRAL_DIR`).
  - Espelho local opcional: `records/execution-history/` (ignorado pelo Git).
