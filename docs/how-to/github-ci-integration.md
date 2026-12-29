# Guia de Integração Contínua (GitHub Actions)

Este guia orienta o desenho, a revisão e a manutenção de workflows do GitHub Actions no `ExecutionInvestigation`, seguindo a [Política Canônica de Governança de Scripts](../validation/script-governance-policy.md).

---

## 1. Princípio Arquitetural: Workflows como Adaptadores

- Workflows em `.github/workflows/*.yml` devem **orquestrar scripts portáveis existentes** (`scripts/verify-all.mjs`, `scripts/build-starter-kit.mjs`, `node --test`).
- **Não concentre regras arquiteturais ou políticas de segurança exclusivamente em YAML.** Sempre que possível, a mesma validação executada na CI deve ser reproduzível localmente pelo desenvolvedor.

---

## 2. Regras Obrigatórias para Workflows

1. **Autossuficiência a partir de checkout limpo (`REG-SCR-003`):**
   - Todos os pré-requisitos devem ser provisionados explicitamente no workflow (`actions/setup-node`, instalação explícita de ferramentas quando aplicável).
   - Proibido depender de estado residual, caches para correção funcional, arquivos ignorados pelo Git (`.local/`, `records/`) ou caminhos locais da máquina do desenvolvedor (`REG-SCR-001`).
2. **Permissões mínimas (Least Privilege):**
   - Declarar `permissions: contents: read` no nível do workflow ou job; conceder `security-events: write` ou outros escopos apenas no job específico que exigir.
   - Definir `persist-credentials: false` em `actions/checkout`.
3. **Actions fixadas por SHA completo:**
   - Referenciar Actions externas pelo hash SHA-1 de 40 caracteres com comentário da versão (ex.: `actions/checkout@11bd71901bbe5b1630ceea73d27597364c9af683 # v4.2.2`).
4. **Proteção contra entradas não confiáveis:**
   - Preferir runners hospedados pelo GitHub para PRs externos.
   - Validar entradas de eventos (`github.event.*`) e nunca interpolar títulos de PR/branch/issue diretamente em comandos shell (`run:`).
5. **Timeouts, falhas e separação de responsabilidades:**
   - Definir `timeout-minutes` proporcional em todo job.
   - Separar workflows de validação (PR/push) de workflows de publicação/release.
   - Nunca usar `continue-on-error: true` ou filtros que convertam falhas obrigatórias ou resultados `NOT_RUN`/`SKIPPED` em aprovação.

---

## 3. Distinção entre CI e Laboratório

| Capacidade | Executável na CI (`ubuntu-latest`) | Exige Laboratório (`LAB_ONLY`) |
| :--- | :--- | :--- |
| Quality Gates portáveis (`QG-CFG`..`QG-META`) | Sim (checkout limpo) | Sim |
| Testes unitários, contrato e integração simulada | Sim | Sim |
| Build e homologação do Starter Kit (`dist/starter-kit/`) | Sim | Sim |
| Execução real de microVM `sbx` (`/dev/kvm`) | Não (`UNSUPPORTED`/`NOT_RUN`) | Sim (`--profile sandbox --require-sbx`) |

Quando uma infraestrutura não existir na CI, registre a limitação explicitamente e execute a homologação complementar em laboratório autorizado.
