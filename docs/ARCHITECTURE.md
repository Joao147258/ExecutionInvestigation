# Visão Arquitetural — ExecutionInvestigation

O `ExecutionInvestigation` é uma ferramenta CLI determinística e uma base de distribuição de capacidades (Starter Kit) em **Node.js ESM puro (`>=24.0.0`)**, com zero dependências externas no runtime central. Sua arquitetura aplica o perfil `cli-distribution-tooling` da **Feature-Modular Architecture (FMA)** descrito em [fma.config.json](../fma.config.json) e formalizado nas ADRs [ADR-001](adr/ADR-001-fma-profile-for-cli-tooling.md), [ADR-004](adr/ADR-004-engineering-ui-and-docker-extension.md), [ADR-005](adr/ADR-005-artifact-governance-and-validation-feature.md) e [ADR-006](adr/ADR-006-external-integration-boundary-and-ui-decoupling.md).

## 1. Mapa de Camadas FMA

| Camada FMA | Caminhos | Responsabilidade | Regra de Dependência |
| :--- | :--- | :--- | :--- |
| **App (Composition Roots)** | `bin/`, `scripts/`, `integrations/docker-desktop-extension/` *(transicional)* | Parsing de CLI, orquestração de quality gates, build do Starter Kit e adaptador transicional Docker Desktop. | Importa `platform` e features exclusivamente via `index.mjs`. |
| **Platform (Transversal)** | `tools/platform/` | Utilitários técnicos sem regra de domínio: `fs-safe`, `cli-args`, `fma-verifier`, `config-verifier`, `quality-checks`, `git-exclude`, `versioning-policy`. | **Nunca** importa de `tools/<feature>`, `integrations/`, `scripts/` ou `bin/`. |
| **Features (Capacidades)** | `tools/{execution-history,machine,projects,investigation,sandbox,labs,launcher,validation,tree-project}/`, `integrations/engineering-ui/` *(transicional)* | Capacidades funcionais coesas com interface pública em `index.mjs`. | Podem importar `platform` e outras features **apenas** via `index.mjs`; nunca importam `app` ou bibliotecas de apresentação externa. |

> **Fronteira planejada para consumidores externos (Onda 8 — [ADR-006](adr/ADR-006-external-integration-boundary-and-ui-decoupling.md)):** `integrations/development-client/` (ainda não implementada) proverá catálogo de capacidades e adaptadores CLI/IPC (JSON/NDJSON) agnósticos de interface para consumidores independentes como o futuro Development Panel, sem incorporar dependências de apresentação no `ExecutionInvestigation`.

## 2. Aprofundamento Arquitetural

- [Contexto do Sistema](architecture/system-context.md)
- [As Sete Camadas Conceituais](architecture/conceptual-layers.md)
- [Dependências entre Módulos e Grafo FMA](architecture/module-dependencies.md)
- [Fluxos de Execução](architecture/execution-flows.md)
- [Dados e Armazenamento](architecture/data-and-storage.md)
- [Fronteiras de Confiança](architecture/trust-boundaries.md)
