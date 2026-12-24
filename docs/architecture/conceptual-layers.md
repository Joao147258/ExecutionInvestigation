# As Sete Camadas Conceituais

> **Nota fundamental:** As sete camadas abaixo descrevem uma **visão conceitual das responsabilidades do ecossistema**. Elas **não** representam sete diretórios físicos nem exigem sete camadas dentro do código-fonte de cada aplicação. No grafo real da FMA ([module-dependencies.md](module-dependencies.md)), a verificação física ocorre sobre `app`, `platform` e `features`.

---

## Visão Geral

| # | Camada | Papel Principal | Materialização Física |
| :-: | :--- | :--- | :--- |
| 1 | **Interação** | Exposição para humanos, CLIs e harnesses | `bin/dev-base.mjs`, `bin/eh-inspect.mjs`, `.agents/agents/`, `.agents/skills/` |
| 2 | **Governança** | Contratos, regras arquiteturais e quality gates | `fma.config.json`, `AGENTS.md`, `scripts/verify-*.mjs` |
| 3 | **Orquestração** | Pipelines compostos e ciclo de distribuição | `scripts/verify-all.mjs`, `scripts/build-starter-kit.mjs`, `scripts/starter-kit/init.mjs` |
| 4 | **Capacidades funcionais** | Features coesas expostas via `index.mjs` | `tools/execution-history/`, `tools/machine/`, `tools/projects/`, `tools/investigation/`, `tools/sandbox/` |
| 5 | **Plataforma** | Infraestrutura transversal sem regra de domínio | `tools/platform/` |
| 6 | **Integrações** | Adaptadores e probes para ferramentas externas | `tools/execution-history/adapters/antigravity/`, probes de `git`, `docker`, `sbx` |
| 7 | **Infraestrutura** | Sistema operacional, POSIX/XDG, processos, containers | `node:fs`, `node:child_process`, `sandbox/`, `templates/starter-kit/modules/containers/` |

---

## 1. Camada de Interação
- **Finalidade:** traduzir intenções humanas ou de agentes de IA em chamadas determinísticas e apresentar saídas legíveis/JSON.
- **Problemas que resolve:** dispersão de comandos ad-hoc e falta de contratos uniformes de entrada/saída.
- **Responsabilidades:** parsing de flags, emissão de `--help`, códigos de saída (`0`/`1`/`2`) e definição de papéis de agentes/skills.
- **Limites:** não implementa lógica de domínio nem acessa arquivos internos de features.
- **Contratos:** [cli-contracts.md](../reference/cli-contracts.md), [agents-and-skills.md](../reference/agents-and-skills.md).
- **Dependências:** Orquestração e Capacidades funcionais (via `index.mjs`).
- **Relação com outras camadas:** consome Orquestração/Features e obedece às regras da Governança.
- **Participação da IA:** agentes selecionam comandos e interpretam JSONs; prompts nunca substituem validação.
- **Materialização:** `bin/dev-base.mjs`, `bin/eh-inspect.mjs`, `.agents/agents/*.md`, `.agents/skills/*/SKILL.md`, `templates/starter-kit/skills/*/SKILL.md`.
- **Validação:** `QG-HARN` (`verify-harness.mjs`) e testes em `tests/inspector/`, `tests/machine/`, `tests/projects/`, `tests/investigation/`.
- **Exemplo concreto:** `node bin/dev-base.mjs machine doctor --json`.
- **Limitações:** arquivos Markdown de agentes orientam o comportamento do harness, mas não impõem bloqueio de sistema operacional.

## 2. Camada de Governança
- **Finalidade:** transformar convenções de engenharia em regras verificáveis por máquina.
- **Problemas que resolve:** erosão arquitetural silenciosa, vazamento de segredos, links quebrados e falso `PASS`.
- **Responsabilidades:** definir fronteiras FMA, política de versionamento (`.local/` vs público), critérios de publicação e quality gates.
- **Limites:** não executa mutações nos projetos investigados.
- **Contratos:** `fma.config.json`, `execution-history.config.json`, catálogo `QG-*` em [quality-gates.md](../how-to/quality-gates.md).
- **Dependências:** Plataforma (`tools/platform/`).
- **Relação com outras camadas:** parametrizada pela Interação e executada pela Orquestração.
- **Participação da IA:** agentes consultam regras e corrigem violações reportadas; não podem desativar gates para forçar aprovação.
- **Materialização:** `AGENTS.md`, `fma.config.json`, `scripts/verify-boundaries.mjs`, `scripts/verify-versioning.mjs`, `scripts/verify-security.mjs`, `scripts/verify-portability.mjs`, `scripts/verify-docs.mjs`, `scripts/verify-publication.mjs`.
- **Validação:** `tests/boundaries/`, `tests/quality-gates/`, `tests/security/`.
- **Exemplo concreto:** `node scripts/verify-boundaries.mjs --target .`.
- **Limitações:** análise estática não substitui revisão de design de domínio.

## 3. Camada de Orquestração
- **Finalidade:** coordenar fluxos compostos que envolvem múltiplos verificadores, build de artefatos ou ciclo de vida no consumidor.
- **Problemas que resolve:** execução fragmentada de verificações, build manual sujeito a erro e atualizações destrutivas.
- **Responsabilidades:** agregar perfis de quality gates (`fast`, `full`, `consumer`, `release`, `sandbox`), construir `dist/starter-kit/` e executar `--plan`/`--apply`/`--update`/`--rollback`/`--remove`.
- **Limites:** não contém regras internas de features; consome-as via `index.mjs`.
- **Contratos:** `distribution-manifest.json` v2.0, `.dev-base-manifest.json`, saída JSON de `verify-all.mjs`.
- **Dependências:** Governança, Capacidades funcionais (`index.mjs`) e Plataforma.
- **Relação com outras camadas:** recebe chamadas da Interação e coordena Governança + Features.
- **Participação da IA:** agentes acionam `verify-all.mjs` e `starter-kit/init.mjs --plan` antes de propor mutações.
- **Materialização:** `scripts/verify-all.mjs`, `scripts/build-starter-kit.mjs`, `scripts/starter-kit/init.mjs`, `scripts/setup-local-exclude.mjs`.
- **Validação:** `tests/distribution/`, `tests/integration/`, `tests/quality-gates/`.
- **Exemplo concreto:** `node scripts/verify-all.mjs --target . --profile full`.
- **Limitações:** em consumidores sem testes próprios, `QG-BEH` é reportado conforme aplicabilidade do alvo.

## 4. Camada de Capacidades Funcionais
- **Finalidade:** encapsular os domínios técnicos do `ExecutionInvestigation`.
- **Problemas que resolve:** código monolítico e acoplamento entre diagnóstico de máquina, catálogo de projetos, investigação e histórico.
- **Responsabilidades:** implementar regras de cada domínio atrás de um entrypoint público único (`index.mjs`).
- **Limites:** nunca importa de `app` (`bin/`, `scripts/`) nem arquivos internos de outra feature.
- **Contratos:** `tools/<feature>/index.mjs` e respectivos `tools/<feature>/README.md`.
- **Dependências:** Plataforma (`tools/platform/`), Integrações e outras features somente via `index.mjs`.
- **Relação com outras camadas:** consumida por Interação e Orquestração.
- **Participação da IA:** facilita leitura focada em uma única feature sem carregar o repositório inteiro.
- **Materialização:** `tools/execution-history/`, `tools/machine/`, `tools/projects/`, `tools/investigation/`, `tools/sandbox/`.
- **Validação:** `QG-ARCH` + suítes dedicadas por feature em `tests/`.
- **Exemplo concreto:** `tools/investigation/collector.mjs` consome `tools/machine/index.mjs`, `tools/projects/index.mjs` e `tools/execution-history/index.mjs`.
- **Limitações:** exige disciplina para manter `index.mjs` enxuto e estável.

## 5. Camada de Plataforma
- **Finalidade:** fornecer utilitários técnicos transversais livres de regras de domínio.
- **Problemas que resolve:** duplicação de escrita atômica, confinamento de caminhos, parsing de CLI, exclusões Git e motores de verificação.
- **Responsabilidades:** `fs-safe.mjs`, `cli-args.mjs`, `fma-verifier.mjs`, `config-verifier.mjs`, `quality-checks.mjs`, `git-exclude.mjs`, `versioning-policy.mjs`.
- **Limites:** **invariante absoluta** — nunca importa de `tools/<feature>/`, `scripts/` ou `bin/`.
- **Contratos:** `tools/platform/index.mjs`.
- **Dependências:** exclusivamente APIs nativas do Node.js e Infraestrutura (SO/Git).
- **Relação com outras camadas:** base transversal para Governança, Orquestração e Capacidades funcionais.
- **Participação da IA:** código só sobe para `platform` quando é genuinamente transversal e agnóstico de domínio.
- **Materialização:** `tools/platform/*.mjs`.
- **Validação:** regras `FMA_PLATFORM_TO_FEATURE` e `FMA_PLATFORM_TO_APP` em `verify-boundaries.mjs` + `tests/security/`.
- **Exemplo concreto:** `assertExternalOutputDir` e `writeFileAtomic` em `tools/platform/fs-safe.mjs`.
- **Limitações:** `quality-checks.mjs` contém padrões estáticos (regex) que complementam, mas não substituem, ferramentas dedicadas como `gitleaks`.

## 6. Camada de Integrações
- **Finalidade:** isolar a comunicação com fontes externas de dados e binários de terceiros.
- **Problemas que resolve:** acoplamento de regras centrais ao formato de um provedor de IA ou a ferramentas opcionais ausentes.
- **Responsabilidades:** leitura somente leitura de fontes do Antigravity, execução segura via `spawnSync(cmd, argsArray)` e sondas injetáveis (`probeCmd`).
- **Limites:** nunca interpola shell strings; degrada graciosamente para `NOT_RUN` ou `BLOCKED` quando binários externos estão ausentes.
- **Contratos:** adaptadores em `tools/execution-history/adapters/antigravity/`, sondas em `tools/sandbox/probe.mjs` e `tools/machine/`.
- **Dependências:** Infraestrutura (processos e filesystem).
- **Relação com outras camadas:** abstraída para as Features e Governança por inversão de dependência.
- **Participação da IA:** agentes consomem resultados normalizados sem conhecer caminhos ou formatos brutos do provedor.
- **Materialização:** `tools/execution-history/adapters/antigravity/*`, chamadas `git`/`docker`/`sbx`/`shellcheck`/`tsc`/`gitleaks`.
- **Validação:** testes com mocks/injetores em `tests/core/`, `tests/sandbox/`, `tests/machine/`.
- **Exemplo concreto:** `probeSandboxHost({ probeCmd, checkKvm })`.
- **Limitações:** formatos externos de provedores podem evoluir independentemente do `ExecutionInvestigation`.

## 7. Camada de Infraestrutura
- **Finalidade:** fornecer os recursos reais de execução no sistema operacional.
- **Problemas que resolve:** portabilidade entre distribuições Linux/WSL2, isolamento de armazenamento XDG e execução isolada opcional.
- **Responsabilidades:** filesystem POSIX, symlinks, permissões `0600`/`0700`, variáveis XDG (`XDG_CONFIG_HOME`, `XDG_STATE_HOME`), containers Docker e microVMs `sbx`.
- **Limites:** Docker e `sbx` são estritamente opcionais; o núcleo executa nativamente em Node.js `>=24.0.0`.
- **Contratos:** XDG Base Directory Specification, `sandbox/sbxenv.schema.json`, `compose.yaml`.
- **Dependências:** kernel Linux / WSL2, runtime Node.js `>=24.0.0`.
- **Relação com outras camadas:** sustenta Plataforma e Integrações.
- **Participação da IA:** não modifica configurações globais do SO sem autorização humana explícita.
- **Materialização:** `sandbox/`, `lab/docker-sandbox/`, `templates/starter-kit/modules/containers/`, `templates/starter-kit/modules/sandbox/`.
- **Validação:** `QG-CONT`, `tests/sandbox/`, `tests/security/linux-portability.test.mjs`.
- **Exemplo concreto:** `resolveXdgDirs()` e `sandbox/scripts/sbx-bootstrap.sh`.
- **Limitações:** `sbx` exige `/dev/kvm` acessível no Linux/WSL2; quando indisponível, o modo Native permanece operacional.
