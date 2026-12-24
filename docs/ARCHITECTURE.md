# Visão Arquitetural — ExecutionInvestigation

O `ExecutionInvestigation` é uma ferramenta CLI determinística e uma base de distribuição de capacidades (Starter Kit) em **Node.js ESM puro (`>=24.0.0`)**. Sua arquitetura aplica o perfil `cli-distribution-tooling` da **Feature-Modular Architecture (FMA)** descrito em [fma.config.json](../fma.config.json) e formalizado na [ADR-001](adr/ADR-001-fma-profile-for-cli-tooling.md).

## 1. Mapa de Camadas FMA

| Camada FMA | Caminhos | Responsabilidade | Regra de Dependência |
| :--- | :--- | :--- | :--- |
| **App (Composition Roots)** | `bin/`, `scripts/` | Parsing de CLI, orquestração de quality gates, build e instalação do Starter Kit. | Importa `platform` e features exclusivamente via `index.mjs`. |
| **Platform (Transversal)** | `tools/platform/` | Utilitários técnicos sem regra de domínio: `fs-safe`, `cli-args`, `fma-verifier`, `config-verifier`, `quality-checks`, `git-exclude`, `versioning-policy`. | **Nunca** importa de `tools/<feature>`, `scripts/` ou `bin/`. |
| **Features (Capacidades)** | `tools/execution-history/`, `tools/machine/`, `tools/projects/`, `tools/investigation/`, `tools/sandbox/`, `tools/labs/`, `tools/launcher/` | Capacidades funcionais coesas com interface pública em `index.mjs`. | Podem importar `platform` e outras features **apenas** via `index.mjs`; nunca importam `app`. |

## 2. Aprofundamento Arquitetural

- [Contexto do Sistema](architecture/system-context.md)
- [As Sete Camadas Conceituais](architecture/conceptual-layers.md)
- [Dependências entre Módulos e Grafo FMA](architecture/module-dependencies.md)
- [Fluxos de Execução](architecture/execution-flows.md)
- [Dados e Armazenamento](architecture/data-and-storage.md)
- [Fronteiras de Confiança](architecture/trust-boundaries.md)
