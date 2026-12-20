# Feature-Modular Architecture (FMA)

> **Nota de autoria:** A *Feature-Modular Architecture (FMA)* é uma proposta arquitetural autoral de João Vitor Dantas ([artigo original](https://joaovitordantas.com.br/posts/feature-modular-architecture-uma-proposta-de-organizacao-modular-de-software)), construída a partir da composição de princípios consolidados (particionamento funcional, Clean Architecture, DDD, Arquitetura Hexagonal e Architecture Fitness Functions). Não se trata de um padrão oficial de mercado nem de um framework rígido.

## 1. Motivação e Problema Resolvido

Sistemas organizados apenas por **particionamento técnico** (`controllers/`, `services/`, `repositories/`) espalham uma mesma funcionalidade por múltiplas pastas e não impõem fronteiras entre domínios. Por outro lado, o **particionamento funcional** puro aproxima arquivos de uma mesma capacidade, mas frequentemente carece de disciplina para separar regras de negócio de infraestrutura compartilhada.

A FMA combina:
1. **Particionamento funcional** para manter cada capacidade coesa.
2. **Separação técnica interna** proporcional à complexidade de cada feature.
3. **Infraestrutura transversal isolada (`platform`)** e **composição explícita (`app`)**.
4. **Verificação automatizada (fitness functions)** para garantir que os limites continuem sendo respeitados ao longo do tempo.

## 2. Organização por Capacidades Funcionais e Limites de uma Feature

Uma **feature** representa uma capacidade funcional ou subdomínio coeso do sistema (ex.: `execution-history`, `machine`, `projects`, `billing`).

- **Coesão funcional:** tudo o que muda pelo mesmo motivo funcional reside na mesma feature.
- **Limites explícitos:** uma feature possui fronteira pública declarada (ex.: `index.mjs` ou `index.ts` na raiz da feature). Arquivos internos (`storage/`, `processing/`, `adapters/`) são privados e **não** devem ser importados diretamente por outras features.
- **Atenção:** a simples existência de um arquivo `index.*` em um subdiretório interno (`features/x/sub/index.mjs`) não o torna uma interface pública autorizada; apenas o entrypoint declarado no contrato arquitetural (`fma.config.json`) representa a fronteira da feature.

## 3. Acoplamento, Encapsulamento e Direção das Dependências

A direção das dependências na FMA é unidirecional e acíclica:

```text
app (composition root) ──▶ features (via entrypoint público) ──▶ platform (transversal)
        │                                                               ▲
        └───────────────────────────────────────────────────────────────┘
```

- **`app/`**: composição, inicialização, CLI/rotas HTTP e injeção de dependências. Pode importar `platform/` e `features/` (via interface pública).
- **`platform/`**: capacidades técnicas transversais independentes de regras de negócio (filesystem seguro, logging, parsing de CLI, verificadores). **Nunca** importa de `features/` nem de `app/`.
- **`features/`**: implementam capacidades funcionais. Nunca acessam arquivos internos de outras features e nunca importam de `app/`.
- **Ciclos**: dependências circulares entre módulos internos são proibidas.

## 4. Isolamento entre Aplicações e Composição

Em repositórios multi-aplicação (`apps/<app>/`), cada aplicação é um ambiente isolado com seu próprio manifesto, lockfile e composição. Imports diretos entre `apps/<A>` e `apps/<B>` são bloqueados por padrão (`allowCrossApp: false`).

## 5. Evolução Independente, Abstrações e Compartilhamento de Código

- **Organização interna proporcional:** uma feature simples pode ter apenas 2 ou 3 arquivos; uma feature complexa pode adotar internamente DDD, Arquitetura Hexagonal (portas e adaptadores) ou camadas `domain`/`application`/`infrastructure`, sem exigir diretórios vazios nem boilerplate artificial.
- **Critério para abstrações:** introduza interfaces/portas quando houver necessidade real de inversão de dependência (ex.: `platform` precisando de comportamento específico, múltiplos adaptadores de provedores, ou isolamento de testes). Evite abstrações especulativas.
- **Critério para compartilhar código:** código só vai para `platform/` quando é puramente técnico e transversal. Regras de negócio compartilhadas entre duas features devem primeiro questionar se os limites das features estão corretos, ou ser expostas pelo contrato público da feature proprietária.

## 6. Relação com DDD, Clean Architecture e SOLID

- **DDD:** inspira a delimitação de fronteiras por capacidades/contextos e linguagem ubíqua dentro de cada feature.
- **Clean Architecture / Hexagonal:** orientam a proteção das regras centrais contra detalhes de infraestrutura e fornecedores externos dentro de features mais complexas.
- **SOLID:** SRP e ISP guiam a coesão interna e contratos públicos enxutos; DIP sustenta a regra de que `platform/` nunca depende de `features/`.

## 7. Aplicabilidade com Agentes de IA

Agentes de IA tendem a degradar arquiteturas criando imports diretos entre pastas vizinhas ou duplicando utilitários. A FMA beneficia fluxos assistidos por IA porque:
- Reduz o escopo de leitura de contexto à pasta da feature relevante.
- Torna contratos explícitos via `index.*` e `fma.config.json`.
- Substitui revisão subjetiva por um verificador determinístico (`verify-boundaries.mjs`) que bloqueia violações mecanicamente.

## 8. Princípios Obrigatórios vs Convenções vs Adaptações

| Categoria | Itens |
| :--- | :--- |
| **Princípios Obrigatórios** | Separação entre composição (`app`), infraestrutura transversal (`platform`) e capacidades (`features`); `platform` não depende de `features`; acesso entre features apenas via contrato público declarado; grafo acíclico; validação determinística. |
| **Convenções do Projeto** | Uso de `apps/<app>/src/(app|platform|features)` para web/APIs ou `bin/` + `scripts/` + `tools/platform/` + `tools/<feature>/` para CLIs; manifesto `fma.config.json`. |
| **Decisões Adaptáveis** | Profundidade interna de cada feature (flat vs DDD/Hexagonal); nomes de entrypoints (`index.mjs`, `index.ts`, `mod.rs`); política de `import type` e exceções documentadas com prazo de revisão. |

## 9. Limitações, Trade-offs e Quando NÃO Adotar

- **Trade-offs:** exige disciplina para manter entrypoints limpos, pode gerar indireção extra ao coordenar fluxos entre múltiplas features e requer manutenção do manifesto `fma.config.json`.
- **Quando não é necessária:** scripts descartáveis, protótipos de poucos arquivos ou utilitários de responsabilidade única onde a própria divisão em features seria artificial.
