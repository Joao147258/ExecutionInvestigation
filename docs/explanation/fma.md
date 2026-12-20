# Feature-Modular Architecture (FMA)

> **Nota de autoria:** A *Feature-Modular Architecture (FMA)* é uma proposta arquitetural autoral de João Vitor Dantas ([artigo original](https://joaovitordantas.com.br/posts/feature-modular-architecture-uma-proposta-de-organizacao-modular-de-software)), construída a partir da composição de princípios consolidados (particionamento funcional, Clean Architecture, DDD, Arquitetura Hexagonal, Monólitos Modulares e Architecture Fitness Functions). **Não se trata de um padrão oficial de mercado** nem de um framework rígido.

---

## 1. Distinção Conceitual Obrigatória

Para evitar confusão entre teoria, configuração e ferramenta, o projeto diferencia quatro conceitos:

| Termo | Significado | Exemplo no Ecossistema |
| :--- | :--- | :--- |
| **FMA** | A proposta arquitetural conceitual (particionamento por features + plataforma transversal + composição + direção de dependências). | Este documento. |
| **Perfil FMA** | A aplicação contextual da FMA a um tipo de sistema, declarada em manifesto. | `cli-distribution-tooling` em `fma.config.json` vs `apps-platform-features` no Starter Kit. |
| **Verificador FMA** | A implementação executável de regras verificáveis sobre o grafo de dependências. | `tools/platform/fma-verifier.mjs` + `scripts/verify-boundaries.mjs`. |
| **Conformidade FMA** | O resultado objetivo das verificações sobre um escopo e momento específicos. | Saída `PASS` / `FAIL` de `verify-boundaries.mjs --target .`. |

> **Importante:** Um grafo de imports acíclico e sem violações de fronteira **não** demonstra integralmente qualidade arquitetural, coesão de domínio ou conformidade com SOLID. Ele comprova apenas as regras estruturais que o verificador consegue medir estaticamente.

---

## 2. Arquitetura de Software vs Organização de Diretórios

Organizar pastas por `features/` não cria arquitetura por si só. Arquitetura diz respeito a **fronteiras, contratos públicos, direção de dependências e custos de mudança**.

- **Particionamento técnico puro** (`controllers/`, `services/`, `repositories/`): espalha uma mesma capacidade por múltiplas pastas e facilita acoplamento acidental entre domínios.
- **Particionamento funcional puro**: aproxima arquivos de uma mesma capacidade, mas sem uma camada `platform/` explícita acaba duplicando utilitários técnicos ou misturando infraestrutura com regra de negócio.
- **FMA**: combina **feature como unidade de responsabilidade** com **infraestrutura transversal isolada (`platform`)** e **composition root explícito (`app`)**.

---

## 3. Fronteiras, Contratos Públicos e Direção de Dependências

A direção das dependências estáticas na FMA é unidirecional e acíclica:

```text
app (composition root) ──▶ features (via entrypoint público) ──▶ platform (transversal)
        │                                                               ▲
        └───────────────────────────────────────────────────────────────┘
```

1. **`app/`**: composição, inicialização, CLIs, rotas e injeção de dependências. Importa `platform/` e `features/` **exclusivamente pelo entrypoint público declarado** (`enforceAppUsesFeatureEntrypoint: true` por padrão).
2. **`platform/`**: utilitários puramente técnicos e transversais. **Nunca** importa de `features/` (`FMA_PLATFORM_TO_FEATURE`) nem de `app/` (`FMA_PLATFORM_TO_APP`).
3. **`features/`**: encapsulam capacidades coesas. **Nunca** importam de `app/` (`FMA_FEATURE_TO_APP`), **nunca** importam arquivos internos de outras features (`FMA_CROSS_FEATURE_INTERNAL`) e **nunca** reexportam arquivos internos contornando contratos (`FMA_REEXPORT_BYPASS`).
4. **Ciclos:** dependências circulares no grafo interno são bloqueadas (`FMA_DEPENDENCY_CYCLE`).
5. **Isolamento entre aplicações:** em monorepos `apps/<app>/`, imports entre aplicações diferentes são bloqueados por padrão (`allowCrossApp: false`, `FMA_CROSS_APP_IMPORT`).

### Dependências Estáticas vs Colaboração em Runtime

Uma feature pode precisar colaborar com outra sem criar dependência estática direta:
- **Em compile/static time:** `app` pode compor duas features via callbacks/portas, ou uma feature pode expor um contrato enxuto em seu `index.*`.
- **Em runtime:** a orquestração ocorre no `app` ou via eventos/adaptadores injetados, mantendo o grafo estático limpo.

---

## 4. Critérios Práticos de Evolução

- **Quando criar, dividir ou unir features:** crie uma feature quando houver responsabilidade funcional coesa com ciclo de mudança próprio; divida quando surgirem subdomínios com razões de mudança independentes; una quando duas features só existem juntas e trocam excesso de detalhes internos.
- **Quando promover para `platform/`:** apenas quando o código for **puramente técnico, transversal e livre de regras de domínio** (ex.: escrita atômica, confinamento de caminhos, parsing de CLI). Regra de negócio compartilhada pertence à feature proprietária, não à `platform/`.
- **Organização interna proporcional:** uma feature simples pode ter 2 ou 3 arquivos na raiz; uma feature complexa pode adotar internamente DDD, Arquitetura Hexagonal ou camadas `domain`/`application`/`infrastructure`, sem boilerplate vazio.

---

## 5. Relação com Abordagens Consolidadas

| Abordagem | Como se relaciona com a FMA |
| :--- | :--- |
| **SOLID** | SRP e ISP orientam features coesas e `index.*` enxutos; DIP fundamenta `platform` livre de dependência de `features`. |
| **DDD** | Inspira a delimitação de fronteiras por subdomínios/contextos e linguagem ubíqua dentro da feature. |
| **Clean Architecture / Hexagonal** | Aplicáveis **dentro** de features complexas para proteger regras centrais contra infraestrutura e fornecedores externos. |
| **Monólitos Modulares** | A FMA funciona como organização prática de monólitos modulares com fronteiras verificáveis por módulo. |
| **Architecture Fitness Functions** | O verificador `verify-boundaries.mjs` atua como *fitness function* estrutural contínua em CI e CLI. |

---

## 6. Exemplos Sintéticos: Arquitetura Válida vs Inválida

### Exemplo Válido (`apps/api/src/`)
```text
apps/api/src/
├── platform/logger.mjs          # Não importa features nem app
├── features/orders/
│   ├── internal.mjs             # Importa ../../platform/logger.mjs
│   └── index.mjs                # Reexporta apenas a API pública de orders
├── features/users/
│   └── index.mjs                # Importa ../orders/index.mjs (entrypoint público)
└── app/main.mjs                 # Importa ../features/users/index.mjs (entrypoint público)
```
**Por que é válido:** direção respeitada (`app -> features -> platform`), acesso exclusivamente por `index.mjs` e grafo acíclico.

### Exemplos Inválidos (Bloqueados por `verify-boundaries.mjs`)
1. `platform/logger.mjs` importa `../features/orders/index.mjs` -> **`FMA_PLATFORM_TO_FEATURE`** (inverte a direção transversal).
2. `features/orders/internal.mjs` importa `../../app/main.mjs` -> **`FMA_FEATURE_TO_APP`** (feature acoplada ao composition root).
3. `app/main.mjs` importa `../features/orders/internal.mjs` -> **`FMA_CROSS_FEATURE_INTERNAL`** (ignora o contrato público `index.mjs`).
4. `features/users/helper.mjs` faz `export { x } from "../orders/internal.mjs"` -> **`FMA_REEXPORT_BYPASS`** (contorna encapsulamento).
5. `features/orders/a.mjs` -> `features/users/index.mjs` -> `features/orders/index.mjs` -> **`FMA_DEPENDENCY_CYCLE`**.

---

## 7. Benefícios, Limitações e Quando NÃO Adotar

- **Benefícios em ambientes assistidos por IA:** reduz o contexto necessário para ler uma feature, explicita contratos públicos (`index.*` + `fma.config.json`) e impede mecanicamente atalhos indevidos gerados por agentes.
- **Limitações:** exige disciplina para não inflar `index.*` nem transformar `platform/` em depósito genérico; o verificador nativo depende de análise léxica (não resolve `import(expr)` dinâmico nem faz inferência de tipos TS).
- **Quando NÃO adotar:** scripts descartáveis, protótipos de poucos arquivos ou utilitários de responsabilidade única onde a divisão em `app/platform/features` seria artificial.
