# ExecutionInvestigation (`dev-base`)

> [English version (README.en.md)](README.en.md) | [Índice da Documentação (docs/README.md)](docs/README.md)

Base determinística, portátil e verificável em **Node.js ESM puro (`>=24.0.0`, zero dependências externas no runtime)** para gerenciamento técnico, investigação de repositórios, diagnóstico de ambiente Linux, rastreamento de históricos de execução (*Execution History*), validação arquitetural (FMA), homologação e bootstrap de projetos via Starter Kit composável.

- **Repositório oficial:** `https://github.com/Joao147258/ExecutionInvestigation`
- **Pacote (`package.json`):** `execution-investigation` (`0.4.0`)
- **CLIs expostas:** `dev-base` (`bin/dev-base.mjs`) e `eh-inspect` (`bin/eh-inspect.mjs`)
- **Licença:** pendente de definição pelo mantenedor (ainda não há arquivo `LICENSE` no repositório).

---

## 1. Origem e Motivação

No desenvolvimento cotidiano de múltiplos projetos — especialmente com apoio de agentes de inteligência artificial — surgem problemas recorrentes que degradam a qualidade e a previsibilidade do trabalho:

1. **Dispersão das responsabilidades de engenharia:** scripts de diagnóstico, checagens de ambiente e validações ficam espalhados entre repositórios, notas locais e comandos ad-hoc.
2. **Duplicação de ferramentas entre projetos:** cada aplicação acaba reimplementando verificações de segurança, versionamento, containers ou estrutura de diretórios.
3. **Dependência excessiva de prompts:** regras arquiteturais, políticas de privacidade e critérios de conclusão dependem apenas de instruções textuais em Markdown, sem verificação mecânica.
4. **Ausência de mecanismos verificáveis de governança:** não há evidência objetiva reproduzível diferenciando o que foi realmente testado daquilo que foi apenas suposto.
5. **Dificuldade de investigar múltiplos projetos:** consultar estado Git, worktrees, diagnósticos de máquina e históricos de execução em diversos repositórios exige ferramentas consistentes e não intrusivas.
6. **Mistura entre gerenciamento, desenvolvimento e experimentação:** ferramentas de controle, laboratórios Docker/sandbox e arquivos privados acabam invadindo os repositórios de aplicação.
7. **Necessidade de preservar evidências operacionais:** investigações técnicas e históricos de execução precisam ser coletados, sanitizados e armazenados sem vazar segredos ou contaminar o código versionado.

---

## 2. Proposta do ExecutionInvestigation

O **ExecutionInvestigation** atua como uma **base independente de ferramentas de engenharia** para:

- **Gerenciamento técnico:** inventário e diagnóstico de ambiente Linux, catálogo XDG de projetos e detecção de Git worktrees.
- **Investigação:** coleta direcionada de evidências (`investigate collect`) e inspeção multi-workspace de históricos (`eh-inspect`).
- **Diagnóstico:** verificação somente leitura de saúde de máquina (`machine doctor`) e repositórios (`projects doctor`).
- **Validação arquitetural:** verificação declarativa de fronteiras na **Feature-Modular Architecture (FMA)** (`verify-boundaries.mjs`).
- **Governança:** política de versionamento e privacidade (`.local/` + `.git/info/exclude`), auditoria de histórico Git e 14 quality gates (`QG-*`).
- **Homologação:** perfis de verificação (`fast`, `full`, `consumer`, `release`, `sandbox`) com semântica explícita de aprovação e bloqueio.
- **Experimentação:** suporte opcional a laboratórios Docker e Docker Sandboxes (`sbx`) com isolamento de credenciais.
- **Integração opcional em projetos consumidores:** distribuição composável via Starter Kit com controle de propriedade (`scaffold` vs `managed`), backups e rollback.

### O que o ExecutionInvestigation NÃO é

- **Não é um framework de desenvolvimento:** não impõe bibliotecas HTTP, ORMs, DI containers ou padrões de UI.
- **Não é um agente de IA:** todas as CLIs e verificadores em `bin/` e `scripts/` operam de forma determinística no terminal sem LLM.
- **Não substitui o harness dos projetos consumidores:** funciona ao lado de qualquer editor, terminal ou CLI de IA.
- **Não obriga aplicações a utilizarem FMA:** o módulo `fma` do Starter Kit é opcional e composável.
- **Não substitui o desenvolvimento direto dentro dos projetos:** cada projeto mantém autonomia total de abertura, build, testes e fluxo Git.
- **Não constitui dependência de runtime das aplicações:** nenhum projeto consumidor importa ou instala o `execution-investigation` em produção.

### Estado Real das Capacidades

| Capacidade | Estado Atual | Observação |
| :--- | :--- | :--- |
| CLIs `dev-base` e `eh-inspect` | **Implementado** | Node.js `>=24.0.0`, ESM `.mjs`, zero dependências npm. |
| Motor *Execution History* v2.1 | **Implementado** | Coleta, sanitização, Content Store, escrita atômica e locks. |
| Verificador declarativo FMA (`fma-verifier.mjs`) | **Implementado** | Lexer ESM/CJS/TS + grafo DFS, `features -> app`, `platform -> app/features`, `app -> feature internal`, ciclos, aliases e exceções. |
| 14 Quality Gates (`verify-all.mjs`) e 5 perfis | **Implementado** | Perfis `fast`, `full`, `consumer`, `release`, `sandbox`; estados `PASS`, `FAIL`, `BLOCKED`, `NOT_RUN`, `NOT_APPLICABLE`. |
| Política de versionamento (`QG-VER`) e `.local/` | **Implementado** | Git `-z`, `core.excludesFile=/dev/null`, suporte a worktrees e auditoria de histórico. |
| Starter Kit composável (`dist/starter-kit/`) | **Implementado** | Módulos `base`, `fma`, `containers`, `sandbox`, `validation`, `execution-history` com resolução de dependências, SHA-256, backup e rollback. |
| Validação de containers e `sbx` (`QG-CONT`) | **Implementado (depende de runtime externo)** | Usa `docker compose config --quiet` e sonda `sbx`; `sbx env plan --clone` é planejamento experimental, não homologação completa automática. |
| Ferramentas auxiliares (`tsc`, `shellcheck`, `gitleaks`) | **Integração opcional** | Executadas quando presentes; reportadas como `NOT_RUN` quando ausentes. |
| Camada externa de gerenciamento (`.ambiente`) | **Conceito complementar externo** | Documentada conceitualmente em [engineering-environment.md](docs/explanation/engineering-environment.md); não é pré-requisito. |

---

## 3. Filosofia e Papel Complementar da IA

A arquitetura do projeto combina rigor determinístico com raciocínio assistido por agentes ([project-philosophy.md](docs/explanation/project-philosophy.md), [determinism-and-ai.md](docs/explanation/determinism-and-ai.md)):

1. **Determinismo:** operações verificáveis (coleta, sanitização, instalação, fronteiras FMA, quality gates) produzem o mesmo resultado para as mesmas entradas.
2. **Inversão de dependência (DIP):** camadas transversais e contratos de capacidades não dependem de implementações concretas de features ou provedores externos.
3. **Composição:** capacidades são adotadas por módulos independentes com dependências explícitas, sem monólito acoplado.
4. **Separação de responsabilidades:** composição (`app`), infraestrutura transversal (`platform`), capacidades (`features`), templates e dados privados possuem limites claros.
5. **Autonomia delimitada:** comandos de leitura jamais mutam o alvo; coleta de evidências é confinada fora do workspace investigado; ações externas ao repositório exigem autorização humana.
6. **Governança verificável:** políticas são traduzidas em verificadores executáveis, não apenas texto.
7. **Rastreabilidade:** proveniência (`projectId`, `canonicalWorkspaceRoot`), hashes SHA-256 e matriz de validação conectam princípio a evidência.
8. **Evolução incremental:** mudanças preservam contratos estáveis (`eh-inspect`, `execution-history.config.json` v1.0).
9. **Verificação por evidências:** aprovação exige execução real; ausências opcionais aparecem como `NOT_RUN` ou `BLOCKED`.
10. **Independência de fornecedores:** sem vínculo obrigatório com modelos, IDEs ou harnesses específicos.
11. **Proporcionalidade arquitetural:** sem abstrações, frameworks ou camadas criadas apenas para aparentar sofisticação.

| Papel | O que o Agente de IA faz | O que o Mecanismo Determinístico verifica |
| :--- | :--- | :--- |
| **Investigação** | Formula hipóteses, interpreta logs e correlaciona sintomas. | Coleta estado Git, inventário, ponteiros de sessão e redige segredos fora do alvo. |
| **Arquitetura** | Decide fronteiras de domínio, coesão e quando criar/dividir features. | Valida grafo de imports, ciclos DFS, entrypoints públicos e direção de camadas. |
| **Qualidade** | Projeta testes, revisa semântica e interpreta trade-offs. | Executa `node --test`, syntax check, `QG-SEC`, `QG-PORT`, `QG-VER`, `QG-DOCS`. |
| **Distribuição** | Adapta arquivos `scaffold` às particularidades do consumidor. | Valida SHA-256, bloqueia sobrescrita de edições locais e mantém rollback seguro. |

---

## 4. Primeiros Passos

### Pré-requisitos
- **Obrigatórios:** Linux (ou **WSL2** no Windows dentro do filesystem Linux, evitando `/mnt/c/`), **Node.js `>=24.0.0`** e **Git**. Nenhuma instalação de pacotes npm é necessária.
- **Opcionais:** Docker Engine + Compose (`QG-CONT`), Docker Sandboxes `sbx` (`QG-CONT` / `--profile sandbox`), ShellCheck (`QG-CODE`), TypeScript `tsc` (`QG-CODE`), Gitleaks (`QG-SEC`).

### Clonagem e Verificação Inicial

```bash
git clone https://github.com/Joao147258/ExecutionInvestigation.git
cd ExecutionInvestigation

# Verificar versões instaladas
node -v
git --version

# Construir a distribuição do Starter Kit e rodar o perfil rápido
node scripts/build-starter-kit.mjs
node scripts/verify-all.mjs --target . --profile fast
```

**Resultado esperado:** `build-starter-kit.mjs` gera `dist/starter-kit/distribution-manifest.json` (`ok: true`) e `verify-all.mjs --profile fast` retorna `"status": "PASS"` com exit code `0`.

### Primeiro Diagnóstico, Quality Gate e Investigação

```bash
# 1. Diagnóstico do ambiente Linux e do próprio repositório (somente leitura)
node bin/dev-base.mjs machine doctor --json
node bin/dev-base.mjs projects doctor --target . --json

# 2. Investigação técnica gravando fora do repositório investigado
node bin/dev-base.mjs investigate collect --workspace . --topic primeiro-diagnostico --output-dir /tmp/ei-out

# 3. Quality gate completo e suíte de testes nativos
node scripts/verify-all.mjs --target . --profile full
node --test tests/*/*.test.mjs
```

Aprofunde passo a passo nos tutoriais completos:
- [Primeira Execução](docs/tutorials/first-execution.md)
- [Primeira Investigação](docs/tutorials/first-investigation.md)
- [Primeiro Projeto com Starter Kit](docs/tutorials/first-project.md)
- [Primeira Validação FMA](docs/tutorials/first-fma-validation.md)
- [Primeiro Laboratório Isolado](docs/tutorials/first-isolated-laboratory.md)

---

## 5. Arquitetura e Capacidades

### Visão Conceitual em 7 Camadas

As sete camadas conceituais explicam o papel lógico do ecossistema — **não** são sete pastas obrigatórias dentro de cada código-fonte ([conceptual-layers.md](docs/architecture/conceptual-layers.md)):

| # | Camada Conceitual | Responsabilidade | Materialização no `ExecutionInvestigation` |
| :-: | :--- | :--- | :--- |
| 1 | **Interação** | Interface para humanos, CLIs e harnesses de IA. | `bin/dev-base.mjs`, `bin/eh-inspect.mjs`, `.agents/agents/`, `.agents/skills/` |
| 2 | **Governança** | Regras, contratos, políticas e quality gates. | `fma.config.json`, `AGENTS.md`, `scripts/verify-*.mjs` |
| 3 | **Orquestração** | Coordenação de pipelines, build e ciclo do Starter Kit. | `scripts/verify-all.mjs`, `scripts/build-starter-kit.mjs`, `scripts/starter-kit/init.mjs` |
| 4 | **Capacidades funcionais** | Features coesas expostas via `index.mjs`. | `tools/execution-history/`, `tools/machine/`, `tools/projects/`, `tools/investigation/`, `tools/sandbox/` |
| 5 | **Plataforma** | Utilitários técnicos transversais sem regra de domínio. | `tools/platform/` (`fs-safe`, `fma-verifier`, `quality-checks`, `git-exclude`, `versioning-policy`) |
| 6 | **Integrações** | Comunicação controlada com fontes e binários externos. | `tools/execution-history/adapters/antigravity/`, probes de `git`, `docker`, `sbx` |
| 7 | **Infraestrutura** | POSIX/XDG, processos filhos, containers e sandboxes. | `templates/starter-kit/modules/containers/`, `sandbox/`, `lab/docker-sandbox/` |

```mermaid
flowchart TB
  Interaction["1. Interação (bin/, Agentes, Skills)"]
  Governance["2. Governança (fma.config.json, Quality Gates, Políticas)"]
  Orchestration["3. Orquestração (verify-all, build-starter-kit, starter-kit/init)"]
  Features["4. Capacidades Funcionais (tools/<feature>/ via index.mjs)"]
  Platform["5. Plataforma Transversal (tools/platform/)"]
  Integrations["6. Integrações (Adaptadores e Probes)"]
  Infra["7. Infraestrutura (POSIX/XDG, Processos, Containers, SBX)"]

  Interaction --> Orchestration
  Interaction --> Features
  Governance --> Orchestration
  Orchestration --> Features
  Orchestration --> Platform
  Features --> Platform
  Features --> Integrations
  Platform --> Infra
  Integrations --> Infra
```

### Materialização Física da FMA

A **Feature-Modular Architecture (FMA)** é uma proposta arquitetural autoral de João Vitor Dantas ([artigo original](https://joaovitordantas.com.br/posts/feature-modular-architecture-uma-proposta-de-organizacao-modular-de-software)). No `ExecutionInvestigation`, ela se materializa no perfil `cli-distribution-tooling` ([ADR-001](docs/adr/ADR-001-fma-profile-for-cli-tooling.md), [fma.config.json](fma.config.json)):

- `app`: `bin/` e `scripts/` (importam features exclusivamente via `index.mjs`).
- `platform`: `tools/platform/` (nunca importa de `features` nem de `app`).
- `features`: `execution-history`, `machine`, `projects`, `investigation` e `sandbox`.

### Starter Kit, Execution History, Docker/SBX e Independência

- **Starter Kit Composável:** distribuído em `dist/starter-kit/` com manifesto v2.0 (`packageVersion`, `coreVersion`, hashes SHA-256), separação `scaffold` vs `managed`, resolução automática de dependências entre módulos (`fma`/`sandbox`/`execution-history` -> `validation`), backups e rollback em `$XDG_STATE_HOME/dev-base/backups/`.
- **Execution History:** motor v2.1 com precedência em 4 níveis, identidade canônica por `realpath` + SHA-256, Content Store deduplicado e `eh-inspect.mjs` sempre em modo somente leitura.
- **Docker e Docker Sandboxes (`sbx`):** modos **Native** (padrão), **SBX Essential** e **SBX Full** (`agent: shell`, sem montagem de `$HOME`, `~/.ssh`, `~/.gemini` ou socket Docker do host).
- **Independência dos Consumidores:** projetos consumidores mantêm suas próprias linguagens, arquiteturas e pipelines, podendo remover o Starter Kit (`--remove`) preservando seus arquivos `scaffold`.

---

## 6. Limitações Conhecidas e Documentação Complementar

- Ferramentas opcionais (`tsc`, `gitleaks`, `sbx`) ausentes no ambiente são registradas como `NOT_RUN` ou `BLOCKED` (no caso de `--require-sbx`), nunca como aprovadas. No perfil `release`, qualquer `FAIL`, `BLOCKED` ou `NOT_RUN` de gate obrigatório reprova a validação.
- A análise léxica nativa do verificador FMA não executa inferência completa de tipos nem resolve imports dinâmicos baseados em expressões (`import(expr)`), que são bloqueados pela política `dynamicImportPolicy: "error"`.
- A operação `sbx env plan --clone` realiza planejamento de ambiente em cópia e é documentada pela Docker como recurso experimental da CLI `sbx`, não substituindo a execução real dos testes dentro da sandbox.
- A escolha e inclusão do arquivo `LICENSE` permanece pendente de decisão do mantenedor.

### Mapa de Documentação

- **Portal Central:** [docs/README.md](docs/README.md) | [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)
- **Explicação:** [Filosofia](docs/explanation/project-philosophy.md) | [Determinismo e IA](docs/explanation/determinism-and-ai.md) | [FMA](docs/explanation/fma.md) | [Inversão de Dependência](docs/explanation/dependency-inversion.md) | [Ambiente de Engenharia](docs/explanation/engineering-environment.md)
- **Guias e Referências:** [Contratos de CLI](docs/reference/cli-contracts.md) | [Quality Gates](docs/how-to/quality-gates.md) | [Estratégia de Validação](docs/validation/validation-strategy.md) | [Fontes Técnicas](docs/reference/technical-sources.md)
- **Governança:** [AGENTS.md](AGENTS.md) | [CONTRIBUTING.md](CONTRIBUTING.md) | [SECURITY.md](SECURITY.md) | [CHANGELOG.md](CHANGELOG.md)
