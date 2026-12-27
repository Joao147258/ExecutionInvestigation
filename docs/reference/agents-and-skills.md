# Catálogo de Agentes e Skills

## 1. Agentes Especializados (`.agents/agents/`)

> **Nota de segurança:** Os limites declarados em Markdown orientam o harness de IA, mas não substituem controles impostos pelo runtime ou sandbox.

| Identificador | Escopo | Permissões | Responsabilidade Principal |
| :--- | :--- | :--- | :--- |
| `repository-investigator` | Workspace | Somente leitura + CLI | Investigação técnica e coleta via `investigate collect` / `eh-inspect`. |
| `architecture-reviewer` | Workspace | Somente leitura + CLI | Auditoria FMA (`fma.config.json`, `verify-boundaries.mjs`, ciclos). |
| `quality-engineer` | Workspace | Leitura/Escrita + CLI | Execução de `verify-all.mjs`, suítes `node:test` e testes de regressão. |
| `security-reviewer` | Workspace | Somente leitura + CLI | Auditoria de segredos, scripts, workflows CI, confinamento de paths, containers e publicação. |
| `documentation-maintainer` | Workspace | Leitura/Escrita + CLI | Consistência entre código, Diátaxis, `tools/*/README.md` e JSDoc. |
| `starter-kit-engineer` | Workspace | Leitura/Escrita + CLI | Empacotamento `dist/starter-kit/`, atualização, rollback e consumidores. |
| `linux-investigator` | Workspace | Somente leitura + CLI | Inventário de runtimes e higiene sanitizada de `~/.local/bin` e `~/.gemini/`. |
| `homologation-reviewer` | Workspace | Somente leitura + CLI | Revisão independente de evidências, cobertura de testes e coerência antes da publicação. |
| `script-architect` | Workspace | Somente leitura + CLI | Especificação arquitetural de scripts, escopo de execução, contratos e integração a Quality Gates. |
| `script-engineer` | Workspace | Leitura/Escrita + CLI | Implementação de scripts portáveis, seguros e testados conforme contratos vigentes. |
| `ci-architect` | Workspace | Somente leitura + CLI | Projeto e revisão de workflows GitHub Actions autossuficientes e reproduzíveis. |
| `operational-homologator` | Workspace | Somente leitura + CLI | Execução de homologação operacional pela perspectiva do consumidor em ambiente limpo. |
| `governance-inspector` | Workspace | Somente leitura + CLI | Auditoria da integridade de regras, contratos, skills, agents, scripts e validadores. |

## 2. Skills Portáteis (`templates/starter-kit/skills/` — distribuídas ao Starter Kit)

| Skill | Módulo no Starter Kit | Finalidade |
| :--- | :--- | :--- |
| `project-bootstrap` | `base` | Personalização inicial de arquivos `scaffold`. |
| `fma-architecture` | `fma` | Estruturação de módulos em `app`, `platform` e `features`. |
| `fma-validation` | `fma` | Execução e diagnóstico de `verify-boundaries.mjs`. |
| `quality-gates` | `validation` | Execução e interpretação de `verify-all.mjs`. |
| `test-engineering` | `validation` | Criação de testes `node:test` e fixtures negativas. |
| `docker-environment-management` | `containers` | Validação de `compose.yaml`, `Dockerfile` e `sbxenv.yaml`. |
| `repository-investigation` | `execution-history` | Investigação somente leitura de repositórios e históricos. |
| `execution-history-integration` | `execution-history` | Integração e diagnóstico do Execution History. |

## 3. Skills Internas do Repositório (`.agents/skills/`)

- `architecture-review`: revisão arquitetural específica do perfil CLI do `ExecutionInvestigation`.
- `secure-publication`: auditoria pré-publicação no GitHub.
- `technical-documentation`: manutenção da documentação Diátaxis e JSDoc.
- `linux-environment-investigation`: procedimentos de diagnóstico com `dev-base machine`.
- `starter-kit-maintenance`: build e homologação de `dist/starter-kit/`.
- `script-engineering`: especificação, implementação e revisão de scripts portáveis e testáveis.
- `script-portability-validation`: detecção de dependências locais e validação em ambientes limpos.
- `github-ci-engineering`: projeto e revisão segura de workflows do GitHub Actions.
- `real-usage-homologation`: homologação pela perspectiva do consumidor fora da árvore de desenvolvimento.
- `security-regression-validation`: avaliação de fronteiras de confiança e regressões de segurança.
- `validator-integrity`: verificação da capacidade real de detecção dos validadores e Quality Gates.

## 4. Convenção de Descoberta pelo Agent CLI

- **Subagentes:** arquivos `.agents/agents/<name>.md` com frontmatter YAML (`name` idêntico ao arquivo sem `.md`, `description` entre 30 e 350 caracteres e lista explícita `tools`).
- **Skills:** diretórios `.agents/skills/<name>/SKILL.md` (ou `templates/starter-kit/skills/<name>/SKILL.md` para distribuição) com frontmatter YAML (`name` idêntico à pasta e `description` entre 40 e 400 caracteres).
- **Validação mecânica:** executada por `QG-HARN` (`scripts/verify-harness.mjs`), `QG-SKILL` (`scripts/verify-skills.mjs`) e pelo kernel `capability-cli.mjs` (`list` e `validate`).
