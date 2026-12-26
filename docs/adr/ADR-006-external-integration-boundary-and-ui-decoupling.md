# ADR-006 — Fronteira Agnóstica de Integração Externa e Desacoplamento da Interface Operacional

- **Status:** Aceito
- **Data:** 2026-12-26
- **Escopo:** `integrations/development-client/` (planejada — Onda 8), `integrations/engineering-ui/`, `integrations/docker-desktop-extension/`, `docs/contracts/evolution.contract.json`
- **Relação com outras ADRs:** Complementa e sucede parcialmente a [ADR-004](ADR-004-engineering-ui-and-docker-extension.md) (transição da interface principal) e integra-se à [ADR-005](ADR-005-artifact-governance-and-validation-feature.md) (governança e validação de contratos).

---

## 1. Contexto

O `ExecutionInvestigation` evoluiu de utilitário CLI para uma plataforma local de engenharia de software (`Node.js >= 24.0.0`, ESM puro, zero dependências externas no runtime). Na [ADR-004](ADR-004-engineering-ui-and-docker-extension.md), a extensão opcional do Docker Desktop (`v0.3.0`) foi desacoplada por meio da biblioteca compartilhada `integrations/engineering-ui/` (`CONTRACT_VERSION = '2.0'`, com **29 operações** em `OPERATION_CATALOG` e **29 ações** em `ALLOWED_ACTIONS`).

Contudo, definiu-se uma mudança de direção arquitetural: a extensão do Docker Desktop deixará de ser a interface principal de gerenciamento do projeto. Futuramente, será desenvolvido um projeto independente — provisoriamente denominado **Development Panel** (em TypeScript, React, Ink e `@inkjs/ui`, executado diretamente no host via CommandLocal `paineldev`) — que consumirá as capacidades providas pelo `ExecutionInvestigation`.

## 2. Problema Arquitetural

1. Manter o Docker Desktop como superfície principal acopla a experiência operacional a um runtime de container/WebView desnecessário para operações locais de CLI, projetos, histórico e governança.
2. Ao mesmo tempo, `integrations/engineering-ui/` contém mistura de ativos reutilizáveis (contratos de operação, políticas de confirmação, controlador de estado) com ativos de apresentação HTML/CSS.
3. Sem uma fronteira puramente funcional e agnóstica de apresentação, o futuro **Development Panel** ou outros consumidores (CLIs externas, GUIs nativas, servidores MCP) correriam o risco de importar módulos internos de `tools/*`, duplicar regras de negócio ou vazar dependências de React/Ink/`@inkjs/ui` para o runtime central.

## 3. Alternativas Consideradas

| Alternativa | Prós | Contras / Motivo da Rejeição |
| :--- | :--- | :--- |
| **A. Incorporar o Development Panel como feature ou workspace interno** | Compartilhamento direto de código. | Viola zero dependências externas no runtime central, acopla ciclos de release e mistura apresentação com provedor. |
| **B. Expor servidor HTTP / daemon WebSocket permanente** | Transporte web familiar. | Introduz daemon permanente, portas locais, superfície de ataque e complexidade operacional sem justificativa comprovada. |
| **C. Fronteira funcional agnóstica `integrations/development-client/` + CLI/IPC estruturada (JSON/NDJSON)** *(Escolhida)* | Zero dependências externas, reutiliza contratos v2.0 e padrão `host-bridge`, suporta múltiplos consumidores e mantém núcleo independente. | Exige formalização explícita de catálogo, protocolo lógico e adaptadores de streaming NDJSON na Onda 8. |

## 4. Decisão

1. **Fronteira Agnóstica Planejada (`integrations/development-client/`):**
   - Será criada na **Onda 8** (`W8-D2`) como camada de integração sem qualquer dependência de apresentação (zero React, Ink, `@inkjs/ui` ou SDK Docker Desktop), estruturada conceitualmente em `contracts/`, `capabilities/`, `operations/`, `adapters/` e `tests/`.
   - Exporá catálogo determinístico de capacidades externas (`externalCapabilityCatalog`) com descoberta dinâmica refletindo exclusivamente o que estiver implementado e verificado.
2. **Protocolo Lógico vs. Transporte:**
   - **Protocolo lógico:** operações consultivas estruturadas (request/response com `contractVersion`, `correlationId`, `exitCode`), fluxo de eventos para operações prolongadas, descoberta de capacidades e cancelamento controlado.
   - **Transporte inicial:** IPC local / CLI estruturada em `JSON` (consultas) e `NDJSON` (eventos de execução), com códigos de saída padronizados (`0 = PASS`, `1 = FAIL`, `2 = BLOCKED`), sem servidores HTTP, daemons adicionais, bancos de dados, filas ou WebSockets.
3. **Preservação do Núcleo e Transição Controlada:**
   - O `ExecutionInvestigation` não depende de nenhum consumidor externo; todas as CLIs (`dev-base`, `eh-inspect`, `ambiente-launcher`) permanecem autônomas.
   - A extensão do Docker Desktop e `integrations/engineering-ui/` permanecem preservadas durante a transição (`lifecycle: transitional`).

## 5. Fronteira e Matriz de Responsabilidades

| Responsabilidade | `ExecutionInvestigation` (Provedor) | `Development Panel` (Consumidor Externo) |
| :--- | :---: | :---: |
| Catálogo público de capacidades, schemas e versionamento | **Proprietário** | Consome |
| Orquestração funcional (`projects`, `labs`, `sandbox`, `validation`, `history`, etc.) | **Proprietário** | Invoca via fronteira |
| Políticas de autorização, confinamento de paths e aprovação humana | **Proprietário** | Respeita / exibe prompts |
| Comunicação estruturada (JSON/NDJSON), correlação e cancelamento | **Proprietário** | Consome eventos |
| Telas, componentes React/Ink/`@inkjs/ui`, temas, navegação e estado visual | **Fora de escopo** | **Proprietário** |
| Distribuição/instalação do painel e CommandLocal `paineldev` | **Fora de escopo** | **Proprietário** |

## 6. Inventário e Classificação das Integrações Existentes

### 6.1. `integrations/engineering-ui/` (`fmaLayer: features`)

| Módulo | Responsabilidade Atual | Classificação | Destino / Estratégia na Onda 8 |
| :--- | :--- | :--- | :--- |
| `contracts/operations.mjs` | Catálogo das **29 operações** (`v2.0`), schemas e compatibilidade de versão | **Reutilizável após desacoplamento** | Extrair núcleo agnóstico para `development-client/capabilities/` (W8-D3) |
| `contracts/waves.mjs` | Modelo das Ondas 0–9 e merge de observações | **Reutilizável após desacoplamento** | Alinhar ao contrato canônico `docs/contracts/evolution.contract.json` |
| `contracts/docs-registry.mjs` | Ajuda contextual e catálogo para UI web | **Temporário na transição** | Mantido apenas enquanto `engineering-ui` existir |
| `state/controller.mjs` & `state/store.mjs` | Controlador de seções, cache TTL e confirmação | **Reutilizável após desacoplamento** | Reaproveitar regras de cache/confirmação sem estado de abas HTML |
| `components/primitives.mjs`, `views/sections.mjs`, `theme/tokens.css`, `preview/*` | Renderização HTML/CSS e preview web | **Temporário na transição / Não migra** | Não migrar componentes visuais para `development-client` |

### 6.2. `integrations/docker-desktop-extension/` (`fmaLayer: app`)

| Módulo | Responsabilidade Atual | Classificação | Destino / Estratégia na Onda 8 |
| :--- | :--- | :--- | :--- |
| `host-bridge.mjs` | Allowlist das **29 ações**, validação de args/alvos, limite de saída e confirmação | **Reutilizável após desacoplamento** | Base para autorização e validação de entrada em `development-client` |
| `host/ie-labs-bridge.sh` | Wrapper POSIX CLI para `dev-base` / `host-bridge.mjs` | **Reutilizável após desacoplamento** | Referência para adaptador CLI/JSON local (W8-D4) |
| `adapters/docker-desktop-adapter.mjs` | Ponte para `window.ddClient.extension.host.cli` | **Específico do Docker Desktop** | Permanece isolado na extensão; candidato à descontinuação futura (W8-D7) |
| `ui/*`, `Dockerfile`, `metadata.json` | WebView e empacotamento Docker Extension | **Específico do Docker Desktop** | Preservar durante transição; descontinuação exige decisão explícita |

## 7. Consequências e Trade-offs

- **Positivas:** Desacoplamento total entre domínio de engenharia e apresentação; zero dependências de UI no runtime; compatibilidade preservada com `engineering-ui` v2.0 durante a transição; homologação interna possível via consumidores simulados (`W8-D6`).
- **Trade-offs:** Coexistência temporária entre `engineering-ui` (transicional) e `development-client` (Onda 8) exige governança rigorosa para evitar duplicação de lógica de domínio.

## 8. Estratégia de Migração e Evolução dos Validadores

1. **Transição sem remoção imediata:** Nenhuma remoção em `engineering-ui` ou `docker-desktop-extension` ocorre nesta etapa; `W8-D7` definirá critérios objetivos de descontinuação.
2. **Evolução de validadores (`CT-10` e W4/W8):**
   - `tools/validation/` receberá validador estrutural e semântico de `docs/contracts/*.json` (`W4-D3`);
   - `QG-CODE` / verificação de `package.json` garantirá ausência contínua de React/Ink/`@inkjs/ui`;
   - Documentação (`QG-DOCS`), scripts (`QG-SCRIPT`) e skills (`QG-SKILL`) permanecerão sincronizados com contratos canônicos sem duplicar dados deriváveis.

## 9. Critérios para Revisão Futura

Esta ADR deve ser reavaliada quando: (a) os entregáveis `W8-D1`..`W8-D4` forem concluídos; (b) o primeiro consumidor externo real (`Development Panel`) integrar-se ao `development-client` e validar o transporte JSON/NDJSON; ou (c) houver decisão explícita de descontinuar a extensão Docker Desktop (`W8-D7`).
