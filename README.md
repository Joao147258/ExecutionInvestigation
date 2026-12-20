# InvestigationExecute (`dev-base`)

Base determinística, portátil e verificável em **Node.js ESM puro (`>=24.0.0`, zero dependências externas no runtime)** para investigação técnica, diagnóstico de ambiente Linux, gestão de projetos, rastreamento de históricos de execução (*Execution History*), validação arquitetural (FMA) e bootstrap de projetos via Starter Kit composável.

> **Nota de nomenclatura:** O nome oficial do repositório e da base integrada é **`InvestigationExecute`** (`investigation-execute` no `package.json`), expondo os binários CLI `dev-base` (`bin/dev-base.mjs`) e `eh-inspect` (`bin/eh-inspect.mjs`).

---

## 1. Apresentação e Problema Resolvido

No desenvolvimento assistido por inteligência artificial, o trabalho cotidiano frequentemente sofre com a **dispersão operacional**: scripts de diagnóstico espalhados, verificações subjetivas feitas apenas por prompts, regras arquiteturais não validadas mecanicamente, mistura entre arquivos privados e artefatos públicos, além de acoplamento entre ferramentas de gerenciamento e o código-fonte das aplicações.

O `InvestigationExecute` resolve esse problema externalizando e padronizando capacidades determinísticas de engenharia:

- **Para desenvolvedores:** reduz tarefas operacionais repetitivas (diagnóstico de máquina, inspeção de repositórios, validação arquitetural, bootstrap e verificação de qualidade), permitindo foco nos problemas de domínio e engenharia.
- **Para agentes de IA:** fornece contratos explícitos, saídas estruturadas em JSON, skills procedimentais e quality gates objetivos que substituem avaliações subjetivas por evidências verificáveis.
- **Para projetos consumidores:** atua como ferramenta de apoio e *scaffold* inicial, sem se tornar uma dependência de runtime das aplicações desenvolvidas.

### Estado Real das Capacidades

| Capacidade | Estado Atual | Observação |
| :--- | :--- | :--- |
| CLI unificada (`dev-base`) e investigador multi-diretório (`eh-inspect`) | **Implementado** | Execução offline em Node.js `>=24.0.0`, zero dependências npm. |
| Motor *Execution History* v2.1 (coleta, sanitização, Content Store, verificação) | **Implementado** | Adaptador nativo para Antigravity; escrita atômica e locks. |
| Verificador declarativo FMA (`verify-boundaries.mjs` + `fma.config.json`) | **Implementado** | Tokenizador léxico + grafo DFS de ciclos, sem dependências externas. |
| 12 Quality Gates (`verify-all.mjs`) e perfis `fast`/`full`/`consumer`/`release` | **Implementado** | Estados explícitos `PASS`, `FAIL`, `BLOCKED`, `NOT_RUN`, `NOT_APPLICABLE`. |
| Política de versionamento (`QG-VER`), `.local/` e `.git/info/exclude` | **Implementado** | Suporte a Git worktrees e saídas delimitadas por NUL (`-z`). |
| Starter Kit composável (`base`, `fma`, `containers`, `sandbox`, `validation`, `execution-history`) | **Implementado** | Separação `scaffold` vs `managed`, SHA-256, backup e rollback. |
| Validação de containers (`compose.yaml`, `Dockerfile`, `sbxenv.yaml`) | **Implementado (depende de runtime externo)** | Usa `docker compose config --quiet` e sonda `sbx`; reporta `BLOCKED`/`NOT_RUN` quando ausentes. |
| Ferramentas auxiliares opcionais (`tsc`, `shellcheck`, `gitleaks`) | **Integração opcional** | Executadas quando presentes no ambiente; reportadas como `NOT_RUN` ou `NOT_APPLICABLE` quando ausentes. |
| Camada privada externa de gerenciamento (*Engineering Control Plane*) | **Conceito complementar externo** | Documentada em [docs/explanation/engineering-environment.md](docs/explanation/engineering-environment.md); não é pré-requisito deste projeto. |

---

## 2. Filosofia e Princípios de Engenharia

O projeto não busca substituir o desenvolvedor, mas fornecer mecanismos previsíveis que eliminem atrito operacional e protejam a integridade dos repositórios:

1. **Determinismo nas operações verificáveis:** coleta, normalização, sanitização, instalação, atualização, validação arquitetural e quality gates produzem resultados reproduzíveis sem depender de LLM.
2. **IA como instrumento de raciocínio e contextualização:** modelos de IA interpretam evidências, formulam hipóteses e escolhem fluxos de trabalho, apoiados por ferramentas determinísticas.
3. **Separação entre decisão e execução:** planejar (`--plan`, `--dry-run`) é sempre separado de aplicar (`--apply`, `--update`), permitindo inspeção prévia antes de qualquer escrita.
4. **Independência de fornecedores e modelos:** nenhuma ferramenta central em `bin/` ou `scripts/` exige um modelo ou harness específico para funcionar no terminal.
5. **Autonomia delimitada:** ferramentas de leitura (`doctor`, `list`, `verify`, `investigate collect`) jamais modificam os alvos investigados; alterações externas ao repositório exigem autorização explícita.
6. **Inversão de dependência (DIP):** camadas transversais e contratos não dependem de implementações concretas de features ou de provedores externos.
7. **Composição de capacidades:** projetos consumidores escolhem apenas os módulos necessários (ex.: adotar FMA e quality gates sem precisar adotar *Execution History* ou Docker).
8. **Separação de responsabilidades:** composição (`bin/`, `scripts/`), infraestrutura transversal (`tools/platform/`), capacidades funcionais (`tools/<feature>/`), templates (`templates/`) e dados locais (`.local/`, `records/`) possuem fronteiras explícitas.
9. **Portabilidade Linux:** aderência à especificação XDG Base Directory, uso de `spawnSync` com argumentos estruturados e proibição de caminhos pessoais ou segredos em artefatos versionados.
10. **Rastreabilidade:** preservação de proveniência (`canonicalWorkspaceRoot`, `projectId`, `sourceRef`), hashes SHA-256 no `distribution-manifest.json` e histórico estruturado.
11. **Segurança por definição de limites:** confinamento de caminhos contra traversal e escapes via symlinks, escrita atômica e redação obrigatória de segredos antes de persistir relatórios.
12. **Validação por evidências:** nenhuma verificação é aprovada por suposição; ferramentas ausentes são registradas como `NOT_RUN` ou `BLOCKED`, e o perfil `release` bloqueia falhas ou omissões.
13. **Evolução incremental e proporcionalidade arquitetural:** estruturas simples permanecem simples; camadas adicionais (como DDD ou Hexagonal dentro de uma feature) são adotadas apenas quando a complexidade justificar.
14. **Reutilização sem abstrações prematuras:** utilitários sobem para `tools/platform/` apenas quando são genuinamente transversais e livres de regras de domínio.

---

## 3. Proposta Arquitetural (Visão Conceitual em 7 Camadas)

O ecossistema pode ser compreendido por meio de **sete camadas conceituais**. Elas representam uma divisão lógica de responsabilidades do ecossistema — **não** sete diretórios físicos obrigatórios dentro de cada código-fonte:

| Camada Conceitual | Responsabilidade | Materialização no `InvestigationExecute` |
| :--- | :--- | :--- |
| **Interação** | Exposição das capacidades para humanos, CLIs e harnesses de IA. | `bin/dev-base.mjs`, `bin/eh-inspect.mjs`, `.agents/agents/`, `.agents/skills/` |
| **Governança** | Regras, contratos, políticas de versionamento e quality gates. | `fma.config.json`, `AGENTS.md`, `scripts/verify-*.mjs` |
| **Orquestração** | Coordenação de pipelines, build de distribuição e ciclo de vida do Starter Kit. | `scripts/verify-all.mjs`, `scripts/build-starter-kit.mjs`, `scripts/starter-kit/init.mjs` |
| **Capacidades funcionais** | Módulos coesos por domínio técnico, com interface pública em `index.mjs`. | `tools/execution-history/`, `tools/machine/`, `tools/projects/`, `tools/investigation/` |
| **Plataforma** | Utilitários técnicos transversais sem regra de domínio. | `tools/platform/` (`fs-safe`, `fma-verifier`, `quality-checks`, `git-exclude`, `versioning-policy`) |
| **Integrações** | Comunicação controlada com fontes externas e ferramentas do sistema. | `tools/execution-history/adapters/antigravity/`, probes de `git`, `docker`, `sbx`, `shellcheck` |
| **Infraestrutura** | Sistema de arquivos POSIX/XDG, processos filhos, containers e sandboxes. | Templates `modules/containers/`, `modules/sandbox/`, `lab/docker-sandbox/` |

```mermaid
flowchart TB
  Interaction["Interação (CLIs bin/, Agentes, Skills)"]
  Governance["Governança (fma.config.json, Quality Gates, Políticas)"]
  Orchestration["Orquestração (verify-all, build-starter-kit, starter-kit/init)"]
  Features["Capacidades Funcionais (execution-history, machine, projects, investigation via index.mjs)"]
  Platform["Plataforma Transversal (tools/platform/: fs-safe, fma-verifier, quality-checks)"]
  Integrations["Integrações (adaptador Antigravity, Git, Docker/SBX probes)"]
  Infra["Infraestrutura (POSIX/XDG, Processos, Containers, Sandboxes)"]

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

---

## 4. Feature-Modular Architecture (FMA) no Projeto

A **Feature-Modular Architecture (FMA)** é uma proposta arquitetural autoral para combinar a coesão do particionamento funcional com separação técnica proporcional e infraestrutura transversal isolada.

No `InvestigationExecute`, a FMA é aplicada com um perfil adaptado para ferramentas CLI e distribuição ([ADR-001](docs/adr/ADR-001-fma-profile-for-cli-tooling.md), [fma.config.json](fma.config.json)):

- **Composition Roots (`app`):** `bin/` e `scripts/` inicializam comandos e compõem as features.
- **Plataforma (`platform`):** `tools/platform/` fornece utilitários transversais e **nunca** importa de `tools/<feature>`, `scripts/` ou `bin/`.
- **Features (`features`):** `tools/execution-history/`, `tools/machine/`, `tools/projects/` e `tools/investigation/` encapsulam suas implementações internas e expõem contratos públicos exclusivamente via `index.mjs` na raiz de cada feature.
- **Validação determinística:** `scripts/verify-boundaries.mjs` (motor em `tools/platform/fma-verifier.mjs`) analisa o grafo de dependências por tokenizador léxico e valida direção de dependências, ciclos (DFS), bypass por reexportação, imports dinâmicos não literais, aliases `tsconfig.json`, exceções com data de revisão e bloqueio de falso `PASS` com zero arquivos analisados.

A definição conceitual completa — incluindo motivação, relação com DDD/Clean/SOLID, critérios de abstração e limites — está em [docs/explanation/fma.md](docs/explanation/fma.md) e [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

---

## 5. Como o Projeto Funciona — Etapa por Etapa

O ciclo operacional do `InvestigationExecute` segue um fluxo determinístico em seis etapas independentes (cada etapa pode ser usada isoladamente conforme a necessidade):

```mermaid
flowchart LR
  E1["1. Diagnóstico e Descoberta"] --> E2["2. Coleta de Evidências"]
  E2 --> E3["3. Execution History"]
  E1 --> E4["4. Starter Kit Composável"]
  E4 --> E5["5. FMA, Privacidade e Quality Gates"]
  E5 --> E6["6. Homologação Isolada (SBX)"]
```

### Etapa 1 — Diagnóstico do Ambiente Linux e Descoberta de Projetos
- **O que entra:** caminhos de raízes locais autorizadas e configuração do sistema operacional.
- **Como funciona:** `tools/machine/` verifica runtimes (`node`, `git`, `docker`, `sbx`), symlinks/sintaxe em `~/.local/bin` e higiene de permissões sem imprimir valores sensíveis. Em paralelo, `tools/projects/` escaneia raízes, identifica Git worktrees (`--git-common-dir` vs `--git-dir`), atualiza o catálogo XDG (`$XDG_CONFIG_HOME/dev-base/projects.json`) preservando status (`active`, `paused`, `archived`) e roda `projects doctor` em modo somente leitura.
- **O que sai:** relatório JSON estruturado (`PASS`, `FAIL`, `BLOCKED`) sem alterar nenhum projeto.
- **Comandos e docs:** `node bin/dev-base.mjs machine doctor --json` | `node bin/dev-base.mjs projects scan --root /caminho/projetos --json` | [tools/machine/README.md](tools/machine/README.md), [tools/projects/README.md](tools/projects/README.md).

### Etapa 2 — Investigação Técnica e Coleta Sanitizada
- **O que entra:** caminho de um workspace (`--workspace`), identificador do caso (`--topic`) e pasta externa (`--output-dir`).
- **Como funciona:** `tools/investigation/` agrega estado Git, `projectDoctor`, inventário de runtimes e ponteiros de sessões anteriores, valida `--topic` com `validateSafeSlug` + `assertConfinedPath` (bloqueando path traversal) e aplica redação obrigatória de segredos (`sanitizeValue`) antes de gravar atomicamente fora do alvo.
- **O que sai:** `evidence.json` e `investigation.md` exclusivamente em `<outputDir>/<slug>/`, mantendo o repositório investigado intocado.
- **Comandos e docs:** `node bin/dev-base.mjs investigate collect --workspace . --topic exemplo --output-dir /tmp/ie-out` | [technical-investigation.md](docs/how-to/technical-investigation.md), [tools/investigation/README.md](tools/investigation/README.md).

### Etapa 3 — Execution History (Captura, Deduplicação e Inspeção)
- **O que entra:** eventos de turno (`scripts/history/on-stop.mjs`) ou consulta histórica (`bin/eh-inspect.mjs`).
- **Como funciona:** `tools/execution-history/` resolve configurações em 4 níveis (CLI > `EH_*` > `execution-history.config.json` > identidade canônica por `realpath` + SHA-256), reconstrói chunks, normaliza e sanitiza segredos, deduplica conteúdo no Content Store e exporta Markdown v2.1 para a central privada (e espelho opcional em `records/execution-history/`). O investigador `eh-inspect.mjs` opera sempre com `--no-mirror` e preserva a origem de cada sessão.
- **O que sai:** históricos verificáveis, idempotentes e isolados entre diretórios homônimos.
- **Comandos e docs:** `node bin/eh-inspect.mjs --workspace /caminho/projeto --list` | [tools/execution-history/README.md](tools/execution-history/README.md).

### Etapa 4 — Empacotamento e Distribuição via Starter Kit Composável
- **O que entra:** código canônico (`tools/execution-history/`, `tools/platform/`, `tools/sandbox/`, `scripts/verify-*.mjs`, `templates/`) e seleção de módulos do consumidor (`base`, `fma`, `containers`, `sandbox`, `validation`, `execution-history`).
- **Como funciona:** `scripts/build-starter-kit.mjs` gera `dist/starter-kit/` e `distribution-manifest.json` v2.0 com hashes SHA-256 e classificação `scaffold` vs `managed`. No projeto destino, `scripts/starter-kit/init.mjs` simula primeiro (`--plan`), cria backup em `$XDG_STATE_HOME/dev-base/backups/<slug>/`, instala/atualiza (`--apply`/`--update`) bloqueando edições locais em `managed` sem sobrescrever `scaffold`, e configura `.git/info/exclude` quando há repositório Git.
- **O que sai:** projeto consumidor autônomo, com rollback (`--rollback <id>`) e remoção limpa (`--remove`).
- **Comandos e docs:** `node scripts/starter-kit/init.mjs --target /tmp/novo-proj --modules base,fma,validation --git-init --plan` | [creating-projects.md](docs/how-to/creating-projects.md), [update-and-uninstall.md](docs/how-to/update-and-uninstall.md).

### Etapa 5 — Validação Arquitetural (FMA), Privacidade e Quality Gates
- **O que entra:** código-fonte, `fma.config.json`, `.gitignore`, `.agents/`, `docs/` e histórico Git.
- **Como funciona:** `scripts/verify-all.mjs` orquestra até 13 quality gates nos perfis `fast`, `consumer`, `full` e `release`:
  - `QG-ARCH` (`verify-boundaries.mjs`): tokeniza ESM/CJS/dynamic/reexport e valida direção FMA, ciclos DFS, aliases e exceções com prazo.
  - `QG-VER` (`verify-versioning.mjs`): usa saídas Git delimitadas por NUL (`-z`) para barrar arquivos privados rastreados, staged ou adicionados à força, symlinks externos e regras amplas no `.gitignore`.
  - `QG-SEC`, `QG-PORT`, `QG-CODE`, `QG-DOCS`, `QG-CONT`, `QG-HARN`, `QG-DIST`, `QG-PUB`, `QG-BEH` (`node --test`) e `QG-CONS` validam segredos, portabilidade, sintaxe, links, containers/SBX, agentes/skills, distribuição e testes.
- **O que sai:** relatório JSON com estados explícitos (`PASS`, `FAIL`, `BLOCKED`, `NOT_RUN`, `NOT_APPLICABLE`); no perfil `release`, qualquer falha ou omissão obrigatória reprova.
- **Comandos e docs:** `node scripts/verify-all.mjs --target . --profile full` | [quality-gates.md](docs/how-to/quality-gates.md), [versioning-and-privacy.md](docs/how-to/versioning-and-privacy.md).

### Etapa 6 — Execução e Homologação Isolada com Docker Sandboxes (`sbx`, Opcional)
- **O que entra:** manifestos declarativos `sandbox/sbxenv.yaml` e perfis `essential` / `full` (`agent: shell`).
- **Como funciona:** `tools/sandbox/` (ou `sandbox/scripts/sbx-bootstrap.sh`, mesmo sem Node.js no host) verifica `sbx` + `/dev/kvm`, valida que nenhum manifesto monta credenciais ou socket Docker do host (`writableEnvFiles: false`, `skills: readonly`) e executa `sbx env plan` (ou `--clone` para homologação em cópia isolada).
- **O que sai:** ambiente reproduzível isolado ou estado `BLOCKED` transparente caso o host não possua `sbx`/KVM (mantendo o modo Native 100% operacional).
- **Comandos e docs:** `node bin/dev-base.mjs sandbox diagnose --json` | `./sandbox/scripts/sbx-bootstrap.sh plan essential` | [sandbox/README.md](sandbox/README.md), [docker-and-sandboxes.md](docs/how-to/docker-and-sandboxes.md).

---

## 6. Relação com Agentes de IA

O projeto separa explicitamente cinco papéis para que agentes de IA operem com segurança e previsibilidade:

- **Agente:** interpreta contexto, formula hipóteses e decide qual capacidade acionar.
- **Ferramenta determinística (`bin/`, `scripts/`):** executa a operação sem depender de LLM.
- **Contrato (`docs/reference/cli-contracts.md`, `fma.config.json`):** define entradas, saídas JSON e fronteiras arquiteturais.
- **Política (`AGENTS.md`, `docs/how-to/versioning-and-privacy.md`):** estabelece limites de escrita, classificação público vs `.local/` e bloqueios de segurança.
- **Verificador (`verify-all.mjs`, `node --test`):** comprova o resultado por evidência mecânica.

Os agentes internos (`.agents/agents/`) e skills internas (`.agents/skills/`) apoiam a evolução do próprio `InvestigationExecute`, enquanto as skills portáteis em `templates/skills/` são empacotadas no Starter Kit para uso nos projetos consumidores. O catálogo completo está em [docs/reference/agents-and-skills.md](docs/reference/agents-and-skills.md).

---

## 7. Independência dos Projetos Consumidores

Utilizar o `InvestigationExecute` como ferramenta de engenharia **não** transforma o projeto em uma dependência de runtime da sua aplicação. Projetos criados ou integrados via Starter Kit mantêm total autonomia sobre:

- Linguagem, framework, arquitetura interna e gerenciador de pacotes próprios.
- Código-fonte, testes, pipelines e harness específico.
- Adoção seletiva de módulos (`base`, `fma`, `containers`, `sandbox`, `validation`, `execution-history`), com remoção limpa via `--remove` preservando arquivos `scaffold`.

---

## 8. Camada Externa de Gerenciamento (Conceitual)

O `InvestigationExecute` pode atuar como fornecedor de capacidades determinísticas para uma camada privada e independente de gerenciamento de engenharia (descrita conceitualmente como um *Engineering Control Plane* em [docs/explanation/engineering-environment.md](docs/explanation/engineering-environment.md) e operacionalmente em [docs/how-to/external-management.md](docs/how-to/external-management.md)). Essa camada externa é inteiramente opcional e não é pré-requisito para usar este repositório.

---

## 9. Navegação pela Documentação

- **Arquitetura e Conceitos:** [Visão Arquitetural](docs/ARCHITECTURE.md) | [Feature-Modular Architecture (FMA)](docs/explanation/fma.md) | [Camada Externa de Gerenciamento](docs/explanation/engineering-environment.md)
- **Decisões Arquiteturais (ADRs):** [ADR-001 (Perfil FMA CLI)](docs/adr/ADR-001-fma-profile-for-cli-tooling.md) | [ADR-002 (Verificador FMA e Tooling)](docs/adr/ADR-002-fma-verifier-and-dev-tooling.md) | [ADR-003 (Starter Kit e Migrações)](docs/adr/ADR-003-starter-kit-ownership-and-migrations.md)
- **Guias Práticos (`how-to`):** [Instalação](docs/how-to/installation.md) | [Utilização](docs/how-to/usage.md) | [Criação de Projetos](docs/how-to/creating-projects.md) | [Projetos Existentes](docs/how-to/existing-projects.md) | [Atualização e Remoção](docs/how-to/update-and-uninstall.md) | [Investigação Técnica](docs/how-to/technical-investigation.md) | [Quality Gates](docs/how-to/quality-gates.md) | [Docker e Sandboxes](docs/how-to/docker-and-sandboxes.md) | [Versionamento e Privacidade](docs/how-to/versioning-and-privacy.md) | [Gerenciamento Externo](docs/how-to/external-management.md)
- **Referências:** [Contratos de CLI](docs/reference/cli-contracts.md) | [Catálogo de Ferramentas](docs/reference/tools-catalog.md) | [Agentes e Skills](docs/reference/agents-and-skills.md) | [Checklist de Publicação](docs/reference/publication-checklist.md) | [Fontes Técnicas](docs/reference/technical-sources.md)
- **Documentação Individual das Ferramentas:** [Platform](tools/platform/README.md) | [Execution History](tools/execution-history/README.md) | [Machine](tools/machine/README.md) | [Projects](tools/projects/README.md) | [Investigation](tools/investigation/README.md)
- **Governança:** [AGENTS.md](AGENTS.md) | [CONTRIBUTING.md](CONTRIBUTING.md) | [SECURITY.md](SECURITY.md) | [CHANGELOG.md](CHANGELOG.md)

---

## 10. Instalação e Utilização

### Requisitos
- **Obrigatórios:** Linux compatível (no Windows, instale e execute diretamente dentro do **WSL2** com `wsl --install -d Ubuntu` no filesystem Linux, evitando `/mnt/c/`), **Node.js `>=24.0.0`** (ESM puro) e **Git**. Nenhuma instalação de pacotes npm é necessária para o núcleo.
- **Opcionais:** Docker Engine + Compose (`QG-CONT`), Docker Sandboxes `sbx` (`QG-CONT`), ShellCheck (`QG-CODE`), TypeScript `tsc` (`QG-CODE` via `tsconfig.json`), Gitleaks (`QG-SEC`).

### Primeiros Comandos

```bash
# Construir distribuição do Starter Kit e validar rapidamente
node scripts/build-starter-kit.mjs
node scripts/verify-all.mjs --target . --profile fast

# Diagnóstico de ambiente, projetos e coleta externa (dados sintéticos)
node bin/dev-base.mjs machine doctor --json
node bin/dev-base.mjs projects doctor --target . --json
node bin/dev-base.mjs investigate collect --workspace . --topic exemplo-diagnostico --output-dir /tmp/ie-out

# Criar novo projeto com Starter Kit (--plan antes de --apply)
node scripts/starter-kit/init.mjs --target /tmp/meu-projeto --modules base,fma,validation --git-init --plan
node scripts/starter-kit/init.mjs --target /tmp/meu-projeto --modules base,fma,validation --git-init --apply

# Verificação completa e suíte de testes
node scripts/verify-all.mjs --target . --profile full
node --test tests/*/*.test.mjs
```

### Limitações Conhecidas
- Ferramentas externas opcionais (`tsc`, `gitleaks`, `sbx`) ausentes no ambiente são reportadas como `NOT_RUN` e não são contabilizadas como aprovadas; no perfil `release`, qualquer gate obrigatório em `FAIL`, `BLOCKED` ou `NOT_RUN` reprova a validação.
- Imports dinâmicos não literais (`import(expr)`) não são resolvidos estaticamente e são tratados pela política `dynamicImportPolicy` em `fma.config.json`.

---

## 11. Segurança e Governança

- **Separação público vs privado:** arquivos particulares locais utilizam `.local/` (coberto por regra única no `.gitignore`) e exclusões particulares de máquina utilizam `.git/info/exclude` via `scripts/setup-local-exclude.mjs` (suportando Git worktrees).
- **Proteção contra vazamentos (`QG-SEC`, `QG-PORT`, `QG-VER`, `QG-PUB`):** verificação determinística de segredos, caminhos pessoais, arquivos privados rastreados/staged/adicionados à força (saídas Git delimitadas por NUL `-z`), symlinks escapando da raiz e histórico de commits.
- **Execução segura:** uso de `spawnSync` sem interpolação de shell, escrita atômica (`writeFileAtomic`), confinamento de caminhos (`assertConfinedPath`) e sanitização de relatórios antes da gravação em disco. Detalhes completos em [SECURITY.md](SECURITY.md) e [docs/how-to/versioning-and-privacy.md](docs/how-to/versioning-and-privacy.md).
