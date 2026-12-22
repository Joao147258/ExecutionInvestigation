# ExecutionInvestigation (`dev-base`)

> [English version (README.en.md)](README.en.md) | [Índice da Documentação (docs/README.md)](docs/README.md)

Base determinística, portátil e verificável em **Node.js ESM puro (`>=24.0.0`, zero dependências externas no runtime)** para investigação técnica, execução controlada, preservação de evidências (*Execution History*), diagnóstico de ambiente Linux, validação arquitetural (FMA), governança, homologação e distribuição composável via Starter Kit.

- **Repositório oficial:** `https://github.com/Joao147258/ExecutionInvestigation`
- **Pacote (`package.json`):** `execution-investigation` (`0.4.0`)
- **CLIs expostas (`package.json#bin`):** `dev-base` (`bin/dev-base.mjs`), `eh-inspect` (`bin/eh-inspect.mjs`) e `ambiente-launcher` (`bin/ambiente-launcher.mjs`)
- **Licença:** pendente de definição pelo mantenedor (ainda não há arquivo `LICENSE` no repositório).

> **Pergunta central do projeto:** *Como organizar investigação, execução, evidências e governança para apoiar o desenvolvimento de software com agentes de IA, preservando a autonomia do desenvolvedor e dos projetos consumidores?*

---

## 1. Identidade, Evolução e Motivação

### Identidade e Relação entre Nomes
- **`ExecutionHistory`:** origem do projeto — motor determinístico de coleta, normalização, sanitização, desduplicação e persistência de históricos de execução (`tools/execution-history/`).
- **Diretório local de manutenção:** o repositório pode ser mantido localmente em uma pasta de trabalho com nome histórico ou específico do ambiente do mantenedor, distinta da identidade pública do pacote.
- **`ExecutionInvestigation` (`execution-investigation`):** identidade pública unificada do produto, integrando o motor de histórico às capacidades de diagnóstico de máquina, catálogo de projetos, investigação externa, validação FMA, sandboxes e Starter Kit.

### Produto Público vs. Ambiente Privado
- **Produto público (este repositório):** CLIs determinísticas (`bin/`), verificadores e quality gates (`scripts/verify-*.mjs`), plataforma transversal (`tools/platform/`), features (`tools/*/`), templates portáteis e distribuição fechada do Starter Kit (`dist/starter-kit/`).
- **Ambiente particular do mantenedor (`~/.ambiente`):** camada externa opcional com integrações privadas, credenciais reais, registry de MCPs e manifesto pessoal (`launcher.json`). Nenhum projeto consumidor nem este repositório dependem de `~/.ambiente` para funcionar, e artefatos específicos do launcher (`tools/launcher/`, `bin/ambiente-launcher.mjs`, `scripts/ambiente-on-stop.mjs`) são excluídos mecanicamente de `dist/starter-kit/`.

### Problemas que Motivaram o Projeto
No desenvolvimento de múltiplos repositórios com apoio de agentes de IA, sete problemas recorrentes motivaram a criação da ferramenta:

1. **Dispersão das responsabilidades de engenharia:** scripts de diagnóstico, checagens de ambiente e validações ficam espalhados entre repositórios e comandos ad-hoc.
2. **Duplicação de ferramentas entre projetos:** cada aplicação reimplementa verificações de segurança, versionamento, containers ou estrutura de diretórios.
3. **Dependência excessiva de prompts:** regras arquiteturais, privacidade e critérios de conclusão dependem apenas de texto em Markdown, sem verificação mecânica.
4. **Ausência de evidências verificáveis:** não há registro estruturado diferenciando execução solicitada, comando observado, verificação aprovada e decisão humana.
5. **Dificuldade de investigar múltiplos projetos:** consultar estado Git, worktrees, saúde de máquina e históricos em vários repositórios exige leitura consistente e não intrusiva.
6. **Mistura entre gerenciamento, desenvolvimento e experimentação:** ferramentas de controle, laboratórios Docker/sandbox e arquivos privados invadem os repositórios de aplicação.
7. **Risco de vazamento em evidências operacionais:** históricos de sessão precisam ser coletados, sanitizados e armazenados sem expor segredos nem contaminar o código versionado.

---

## 2. Fronteiras e Estado Real das Capacidades

O **ExecutionInvestigation** separa explicitamente suas responsabilidades das regras de negócio das aplicações e de propostas futuras de outras plataformas:

| Relação / Fronteira | Responsabilidade do `ExecutionInvestigation` | O que permanece externo |
| :--- | :--- | :--- |
| **Agentes e CLIs de IA** | Fornece ferramentas determinísticas de leitura, coleta e validação; o launcher aplica perfis e `forbiddenPaths`. | Raciocínio, interpretação de sintomas e geração de código pelo modelo; isolamento de processo pelo SO/sandbox. |
| **Harnesses de desenvolvimento** | Valida metadados de `.agents/` (`QG-HARN`, `QG-INT`) e fornece hooks opcionais (`on-stop.mjs`). | Regras específicas de cada IDE/CLI e workflows particulares do usuário. |
| **Projetos consumidores** | Distribui módulos composáveis (`scaffold` vs `managed`) com backup e rollback, sem acoplar runtime. | Arquitetura interna, domínio de negócio, linguagem e dependências de produção de cada aplicação. |
| **Configurações privadas (`~/.ambiente`)** | Oferece contratos portáteis (`launcher`, `sandbox`) alimentados por manifesto externo. | Credenciais, tokens, políticas pessoais e caminhos reais privados. |
| **Fontes de histórico dos provedores** | Lê `transcript*.jsonl` via adaptador (`adapters/antigravity/`) e valida proveniência estrutural (`source === 'SYSTEM'`). | Formato interno do provedor e garantia criptográfica de origem no arquivo fonte. |
| **Containers e sandboxes opcionais** | Valida `compose.yaml`, `Dockerfile`, `sbxenv.yaml` e sonda `docker`/`sbx` (`QG-CONT`). | Runtime Docker/KVM do host e execução real dentro da sandbox (`sbx env plan --clone` é experimental). |
| **Starter Kit** | Empacota `dist/starter-kit/` com manifesto v2.0, hashes SHA-256 e bloqueio de acoplamento local (`verify-template.mjs`). | Customizações locais do consumidor em arquivos `scaffold`. |

### O que o ExecutionInvestigation NÃO é
- **Não é um framework de desenvolvimento** nem dependência de runtime das aplicações em produção.
- **Não é um agente de IA:** todas as CLIs e verificadores operam deterministicamente no terminal sem LLM.
- **Não obriga aplicações a utilizarem FMA:** o módulo `fma` do Starter Kit é opcional e composável.
- **Não substitui o desenvolvimento direto dentro dos projetos:** cada repositório mantém autonomia total de abertura, build, testes e Git.

### Estado Real das Capacidades

| Capacidade | Estado Atual | Observação |
| :--- | :--- | :--- |
| CLIs `dev-base` e `eh-inspect` | **Implementado** | Node.js `>=24.0.0`, ESM `.mjs`, zero dependências npm. |
| Launcher `ambiente-launcher` (`tools/launcher/`) | **Implementado** | Perfis explícitos (`--profile`), recusa de `forbiddenPaths`, separação de `records/ambiente/` via `scripts/ambiente-on-stop.mjs`. |
| Motor *Execution History* v2.1 | **Implementado** | Coleta, normalização (incluindo `SYSTEM_MESSAGE` assíncronas), sanitização, Content Store, escrita atômica e locks. |
| Verificador declarativo FMA (`fma-verifier.mjs`) | **Implementado** | Lexer ESM/CJS/TS + grafo DFS, regras de camada, ciclos, aliases e exceções documentadas. |
| 14 Quality Gates (`verify-all.mjs`) e 5 perfis | **Implementado** | `fast`, `full`, `consumer`, `release`, `sandbox`; inclui `QG-INT` em `full`/`release` e `CHANGELOG_NOT_UPDATED` em `QG-PUB`. |
| Política de versionamento (`QG-VER`) e `.local/` | **Implementado** | Git `-z`, `core.excludesFile=/dev/null`, suporte a worktrees e auditoria de histórico. |
| Starter Kit composável (`dist/starter-kit/`) | **Implementado** | Módulos `base`, `fma`, `containers`, `sandbox`, `validation`, `execution-history` com SHA-256, backup, rollback e gate `LOCAL_COUPLING`. |
| Validação de containers e `sbx` (`QG-CONT`) | **Implementado (depende de runtime externo)** | Usa `docker compose config --quiet` e sonda `sbx`. |
| Ferramentas auxiliares (`tsc`, `shellcheck`, `gitleaks`) | **Integração opcional** | Executadas quando presentes; reportadas como `NOT_RUN` quando ausentes. |

---

## 3. Princípios, Papel da IA e Rastreabilidade

A arquitetura traduz princípios declarados em contratos executáveis e verificações mecânicas ([project-philosophy.md](docs/explanation/project-philosophy.md), [determinism-and-ai.md](docs/explanation/determinism-and-ai.md)):

### Matriz Sintética de Princípios e Evidências

| Eixo / Princípio | Decisão ou Contrato | Mecanismo / Implementação | Verificação / Limitação |
| :--- | :--- | :--- | :--- |
| **Determinismo** | Mesmas entradas produzem mesmas saídas | `canonicalStringify`, ordenação determinística, hashes SHA-256 | Verificado em `tests/core/`; saídas externas dependem do estado do FS/Git no momento. |
| **Papel complementar da IA** | IA interpreta; código coleta e valida | `bin/*` e `scripts/*` sem LLM; agentes/skills em `.agents/` | Qualidade semântica continua dependente de revisão humana/IA. |
| **Observação vs. intervenção** | Leitura nunca muta; mutação exige plano/backup | `doctor`, `eh-inspect`, `investigate collect`, `--plan` / `--apply` | Alterações externas ao repo (Classe C) dependem de regra e aprovação humana. |
| **Autonomia delimitada** | Escopos e destinos explícitos | `assertConfinedPath`, `assertExternalOutputDir`, `profiles`, `forbiddenPaths` | Launcher (Nível 1) restringe `--add-dir`, mas sem `--sandbox`/SO não bloqueia leitura absoluta (Nível 2). |
| **Modularidade e FMA** | Camadas `app`, `platform`, `features` via `index.mjs` | `fma.config.json` + `tools/platform/fma-verifier.mjs` | FMA verifica grafo estático; não mede coesão de domínio nem acoplamento por subprocessos. |
| **Inversão de dependência (DIP)** | Contratos desacoplados de provedores/ambientes | `adapters/antigravity/`, manifesto `launcher.json` externo | Regras de negócio da aplicação ficam fora do escopo do projeto. |
| **Independência** | Zero dependências npm e zero acoplamento em produção | `package.json` sem `dependencies`, uso CLI/Starter Kit | Requer Node.js `>=24.0.0` e Git no ambiente de execução. |
| **Composição e propriedade** | Módulos opcionais e preservação de edições locais | `distribution-manifest.json` v2.0 (`scaffold` vs `managed`), rollback | Atualizações bloqueiam sobrescrita se arquivo `managed` foi alterado localmente. |
| **Identidade e proveniência** | Associação canônica de workspace, sessão e tarefa | `realpath` + SHA-256 (`projectId`), `SYSTEM_MESSAGE` (`source === 'SYSTEM'`) | Sem código no cabeçalho ou em conflito, tarefa fica `UNKNOWN`/pendente. |
| **Fidelidade e armazenamento** | Preservar evidências e desduplicar conteúdo idêntico | `ContentStore`, `sanitizer.mjs`, `CONFLICTING_TASK_COMPLETION` | Regex de segredos não garante detecção universal; `sk-`/`sk_` longos têm falso positivo residual. |
| **Persistência e recuperação** | Escrita segura e recuperação de falhas | `writeFileAtomic`, locks com PID/stale, `reconcileStorage` | Garante atomicidade de arquivo/lock; durabilidade física depende do sistema de arquivos. |
| **Privacidade e portabilidade** | Zero caminhos pessoais e zero código local no Starter Kit | `QG-PORT`, `QG-SEC`, `QG-VER`, `verify-template.mjs` (`LOCAL_COUPLING`) | Separação pessoal vs. emprego na sessão aberta depende de disciplina/política quando não há sandbox. |
| **Governança proporcional** | Perfis por contexto com bloqueio explícito | `verify-all.mjs --profile fast\|full\|consumer\|release\|sandbox` | Ferramentas opcionais ausentes viram `NOT_RUN` fora de `release`/flags estritas. |

### Distinções Conceituais Obrigatórias

Para evitar falsas garantias na documentação, nos relatórios e no futuro paper técnico, o projeto preserva dez distinções explícitas:

1. **Comando solicitado vs. comando executado vs. resultado observado:** registrar uma chamada de ferramenta não prova que o comando terminou nem qual foi seu `exitCode`.
2. **Execução concluída vs. verificação aprovada vs. homologação humana:** rodar um script sem exceção não equivale a gate `PASS`, e gate `PASS` não substitui aceite humano.
3. **Histórico exportado vs. coleta completa vs. tarefa concluída:** o hook `Stop` marca o fim de um turno; tarefas em segundo plano sem código confiável permanecem pendentes (`UNKNOWN`/`RUNNING`).
4. **Identidade de conteúdo vs. identidade de evento vs. procedência da fonte:** conteúdos idênticos compartilham slot no `ContentStore`, mas cada evento mantém `eventId`, ordem e origem (`F01`, linha, passo).
5. **Reconstrução sanitizada vs. preservação do conteúdo original:** a exportação sanitiza antes de gravar (`[REDACTED:...]`), não sendo possível nem desejável recuperar segredos redigidos.
6. **Atomicidade vs. durabilidade vs. recuperação:** `writeFileAtomic` (arquivo temporário + `rename`) evita arquivo truncado; `reconcileStorage` e `rollback` recuperam divergências conhecidas.
7. **Restrição de diretórios no launcher vs. isolamento efetivo do processo:** filtrar `--add-dir` e `forbiddenPaths` (Nível 1) não impede leitura por caminho absoluto sem sandbox/permissões do SO (Nível 2).
8. **Regra arquitetural verificada vs. qualidade semântica da arquitetura:** `QG-ARCH: PASS` comprova ausência de ciclos e violações de importação declaradas, não boa modelagem de domínio.
9. **Ferramenta opcional não executada vs. requisito obrigatório aprovado:** `NOT_RUN` (ex.: `tsc` ou `gitleaks` ausentes) significa não verificado, nunca aprovado.
10. **Benefício esperado vs. benefício medido:** ganhos de produtividade ou redução de erro são hipóteses operacionais até serem medidos em uso controlado.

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
| 1 | **Interação** | Interface para humanos, CLIs e harnesses de IA. | `bin/dev-base.mjs`, `bin/eh-inspect.mjs`, `bin/ambiente-launcher.mjs`, `.agents/agents/`, `.agents/skills/` |
| 2 | **Governança** | Regras, contratos, políticas e quality gates. | `fma.config.json`, `AGENTS.md`, `scripts/verify-*.mjs` |
| 3 | **Orquestração** | Coordenação de pipelines, build e ciclo do Starter Kit. | `scripts/verify-all.mjs`, `scripts/build-starter-kit.mjs`, `scripts/starter-kit/init.mjs` |
| 4 | **Capacidades funcionais** | Features coesas expostas via `index.mjs`. | `tools/execution-history/`, `tools/machine/`, `tools/projects/`, `tools/investigation/`, `tools/sandbox/`, `tools/launcher/` |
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

No `ExecutionInvestigation`, a **Feature-Modular Architecture (FMA)** se materializa no perfil `cli-distribution-tooling` ([ADR-001](docs/adr/ADR-001-fma-profile-for-cli-tooling.md), [fma.config.json](fma.config.json)):

- `app`: `bin/` e `scripts/` (importam features exclusivamente via `index.mjs`).
- `platform`: `tools/platform/` (nunca importa de `features` nem de `app`).
- `features`: `execution-history`, `machine`, `projects`, `investigation`, `sandbox` e `launcher`.

### Starter Kit, Execution History, Docker/SBX e Independência

- **Starter Kit Composável:** distribuído em `dist/starter-kit/` com manifesto v2.0 (`packageVersion`, `coreVersion`, hashes SHA-256), separação `scaffold` vs `managed`, resolução automática de dependências entre módulos (`fma`/`sandbox`/`execution-history` -> `validation`), backups e rollback em `$XDG_STATE_HOME/dev-base/backups/`.
- **Execution History:** motor v2.1 com precedência em 4 níveis, identidade canônica por `realpath` + SHA-256, Content Store deduplicado e `eh-inspect.mjs` sempre em modo somente leitura.
- **Docker e Docker Sandboxes (`sbx`):** modos **Native** (padrão), **SBX Essential** e **SBX Full** (`agent: shell`, sem montagem de `$HOME`, `~/.ssh`, `~/.gemini` ou socket Docker do host).
- **Independência dos Consumidores:** projetos consumidores mantêm suas próprias linguagens, arquiteturas e pipelines, podendo remover o Starter Kit (`--remove`) preservando seus arquivos `scaffold`.

---

## 6. Limitações Conhecidas, Evidências e Base Documental

### Limitações Conhecidas
- **Ferramentas opcionais e status:** `tsc`, `gitleaks` e `sbx` ausentes no ambiente são registrados como `NOT_RUN` ou `BLOCKED` (com `--require-sbx`), nunca como aprovados.
- **Escopo estático da FMA:** a análise léxica nativa não executa inferência completa de tipos, bloqueia imports dinâmicos por expressão (`dynamicImportPolicy: "error"`) e não restringe grafos permitidos entre features via `index.mjs`.
- **Sanitização por regex:** `KNOWN_TOKEN_PREFIX` reduz risco para padrões conhecidos, mas não detecta segredos arbitrários e mantém falso positivo residual para identificadores iniciados por `sk-`/`sk_` com 10+ caracteres.
- **Isolamento no launcher:** `profiles` e `forbiddenPaths` atuam na abertura da sessão (Nível 1); sem `--sandbox` ou restrição do SO, não bloqueiam leituras absolutas dentro de uma sessão já aberta (Nível 2).
- **Evidência histórica vs. revisão atual:** registros em `records/` ou testes antigos não comprovam execução na revisão atual; cada revisão exige execução atualizada dos gates e suítes.
- **Experimental / Pendente:** `sbx env plan --clone` é experimental na CLI `sbx`; a escolha e inclusão de `LICENSE` permanece pendente de decisão do mantenedor.

### Hierarquia de Fontes e Separação Analítica
Ao investigar ou produzir documentação técnica derivada (como papers ou auditorias), o projeto adota ordem estrita de evidência: **1)** código e contratos da revisão atual; **2)** testes e verificadores executados; **3)** ADRs e documentação vigente; **4)** histórico Git; **5)** registros de execução; **6)** fontes primárias externas — separando sempre *fundamentos*, *escolhas de implementação*, *convenções operacionais*, *garantias verificadas*, *benefícios esperados*, *limitações conhecidas* e *possibilidades futuras*.

### Mapa de Documentação

- **Portal Central:** [docs/README.md](docs/README.md) | [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)
- **Explicação:** [Filosofia](docs/explanation/project-philosophy.md) | [Determinismo e IA](docs/explanation/determinism-and-ai.md) | [FMA](docs/explanation/fma.md) | [Inversão de Dependência](docs/explanation/dependency-inversion.md) | [Ambiente de Engenharia](docs/explanation/engineering-environment.md)
- **Guias e Referências:** [Contratos de CLI](docs/reference/cli-contracts.md) | [Quality Gates](docs/how-to/quality-gates.md) | [Estratégia de Validação](docs/validation/validation-strategy.md) | [Fontes Técnicas](docs/reference/technical-sources.md)
- **Governança:** [AGENTS.md](AGENTS.md) | [CONTRIBUTING.md](CONTRIBUTING.md) | [SECURITY.md](SECURITY.md) | [CHANGELOG.md](CHANGELOG.md)
