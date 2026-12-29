# Documentação do ExecutionInvestigation

Portal central de documentação organizado segundo o modelo **Diátaxis** ([diataxis.fr](https://diataxis.fr/)), complementado por documentação de **Arquitetura** e **Validação**.

## Navegação por Perfil e Objetivo

| Se você deseja... | Categoria | Comece por |
| :--- | :--- | :--- |
| Aprender na prática pela primeira vez | `tutorials/` | [Primeira Execução](tutorials/first-execution.md) · [Primeiro Projeto](tutorials/first-project.md) |
| Resolver uma tarefa operacional específica | `how-to/` | [Quality Gates](how-to/quality-gates.md) · [Investigação Técnica](how-to/technical-investigation.md) |
| Entender os porquês, filosofia e FMA | `explanation/` | [Filosofia do Projeto](explanation/project-philosophy.md) · [FMA](explanation/fma.md) |
| Compreender camadas, fluxos e fronteiras | `architecture/` | [Visão Arquitetural](ARCHITECTURE.md) · [7 Camadas Conceituais](architecture/conceptual-layers.md) |
| Consultar contratos exatos de CLI e fontes | `reference/` | [Contratos de CLI](reference/cli-contracts.md) · [Fontes Técnicas](reference/technical-sources.md) |
| Verificar como garantias são comprovadas | `validation/` | [Estratégia de Validação](validation/validation-strategy.md) |
| Consultar histórico de decisões | `adr/` | [ADR-001](adr/ADR-001-fma-profile-for-cli-tooling.md) · [ADR-002](adr/ADR-002-fma-verifier-and-dev-tooling.md) · [ADR-003](adr/ADR-003-starter-kit-ownership-and-migrations.md) |

---

## Mapa Completo

### 1. Explanation (Compreensão e Fundamentos)
- [Filosofia do Projeto](explanation/project-philosophy.md) — Motivação, proporcionalidade e separação entre gerenciamento e desenvolvimento.
- [Determinismo e IA](explanation/determinism-and-ai.md) — O que ferramentas determinísticas garantem vs o que agentes interpretam.
- [Feature-Modular Architecture (FMA)](explanation/fma.md) — Conceitos, relações com SOLID/DDD/Clean/Hexagonal e exemplos sintéticos.
- [Inversão de Dependência nas Integrações](explanation/dependency-inversion.md) — Contratos de capacidade, adaptadores, resolução de credenciais e evidências.
- [Camada Externa de Gerenciamento](explanation/engineering-environment.md) — Conceito público do `.ambiente` sem acoplamento aos projetos.

### 2. Architecture (Estrutura e Fronteiras)
- [Síntese Arquitetural](ARCHITECTURE.md)
- [Contexto do Sistema](architecture/system-context.md)
- [As Sete Camadas Conceituais](architecture/conceptual-layers.md)
- [Dependências entre Módulos e Grafo FMA](architecture/module-dependencies.md)
- [Fluxos de Execução](architecture/execution-flows.md)
- [Dados e Armazenamento](architecture/data-and-storage.md)
- [Fronteiras de Confiança](architecture/trust-boundaries.md)

### 3. Tutorials (Aprendizado Orientado pela Prática)
- [Primeira Execução](tutorials/first-execution.md)
- [Primeira Investigação](tutorials/first-investigation.md)
- [Primeiro Projeto com Starter Kit](tutorials/first-project.md)
- [Primeira Validação FMA](tutorials/first-fma-validation.md)
- [Primeiro Laboratório Isolado](tutorials/first-isolated-laboratory.md)

### 4. How-to Guides (Procedimentos por Tarefa)
- [Instalação](how-to/installation.md) · [Utilização](how-to/usage.md)
- [Criação de Projetos](how-to/creating-projects.md) · [Projetos Existentes](how-to/existing-projects.md) · [Atualização, Rollback e Remoção](how-to/update-and-uninstall.md)
- [Investigação Técnica](how-to/technical-investigation.md) · [Quality Gates](how-to/quality-gates.md)
- [Desenvolvimento de Scripts](how-to/script-development.md) · [Integração Contínua (CI)](how-to/github-ci-integration.md) · [Homologação de Uso Real](how-to/real-usage-homologation.md)
- [Docker e Sandboxes](how-to/docker-and-sandboxes.md) · [Versionamento e Privacidade](how-to/versioning-and-privacy.md) · [Gerenciamento Externo](how-to/external-management.md)

### 5. Reference (Contratos e Especificações)
- [Contratos de CLI](reference/cli-contracts.md)
- [Catálogo de Ferramentas](reference/tools-catalog.md)
- [Catálogo de Agentes e Skills](reference/agents-and-skills.md)
- [Checklist de Publicação](reference/publication-checklist.md)
- [Fontes Técnicas Consultadas](reference/technical-sources.md)

### 6. Validation & ADRs
- [Estratégia de Validação e Matriz de Garantias](validation/validation-strategy.md)
- [Política Canônica de Governança de Scripts](validation/script-governance-policy.md) · [Contrato JSON](contracts/script-governance.contract.json)
- [Schema de Contratos de Implementação](contracts/schemas/implementation-contract.schema.json) · [IMP-W1-LAB-ISOLATION](contracts/implementations/IMP-W1-LAB-ISOLATION.json)
- [ADR-001: Perfil FMA para Ferramenta CLI e Distribuição](adr/ADR-001-fma-profile-for-cli-tooling.md)
- [ADR-002: Motor de Verificação FMA e Ferramentas Auxiliares](adr/ADR-002-fma-verifier-and-dev-tooling.md)
- [ADR-003: Propriedade de Arquivos e Migrações no Starter Kit](adr/ADR-003-starter-kit-ownership-and-migrations.md)
