---
name: fma-architecture
description: >-
  Use esta skill quando for projetar, estruturar ou refatorar módulos seguindo a
  Feature-Modular Architecture (FMA), definindo app, platform, features e interfaces públicas.
---

# Estruturação com Feature-Modular Architecture (FMA)

## 1. Visão Geral e Entradas
- **Objetivo Operacional**: Organizar capacidades funcionais em features coesas, isolando infraestrutura transversal em `platform` e composição em `app`, com limites verificáveis em `fma.config.json`.
- **Entradas Requeridas**: Raiz do projeto, lista de capacidades funcionais e perfil do sistema (aplicação web/API em `apps/<app>/src/` ou CLI/ferramenta em `tools/`).
- **Pré-condições**: Existência de `fma.config.json` ou estrutura inicial do Starter Kit.

## 2. Procedimento Passo a Passo
1. **Passo 1: Mapear Capacidades e Perfil**:
   - Identificar o composition root (`app` / `bin/` + `scripts/`), os serviços técnicos transversais (`platform`) e as capacidades funcionais (`features`).
   - Não criar subcamadas internas vazias (DDD/Hexagonal só quando a complexidade da feature justificar).
2. **Passo 2: Declarar Fronteiras em `fma.config.json`**:
   - Registrar `roots`, `layers.app`, `layers.platform`, `layers.features` e `entrypoints` (ex.: `index.mjs` ou `index.ts`).
   - Definir `dynamicImportPolicy` (`error` recomendado) e `typeOnlyPolicy`.
3. **Passo 3: Expor Contratos Públicos e Validar**:
   - Exportar apenas a API pública no entrypoint raiz da feature; manter implementações internas privadas.
   - Executar:
     ```bash
     node scripts/verify-boundaries.mjs --target .
     ```
   - Confirmar `status: "PASS"` e `checkedFiles > 0`.

## 3. Matriz de Erros e Recuperação
| Falha / Sintoma Comum | Causa Raiz Provável | Procedimento de Correção |
| :--- | :--- | :--- |
| `FMA_PLATFORM_TO_FEATURE` | Módulo em `platform` importou uma feature | Inverter a dependência recebendo callback/porta ou mover o contrato para `platform`. |
| `FMA_CROSS_FEATURE_INTERNAL` | Feature importou arquivo interno de outra feature | Exportar o símbolo no `index.*` raiz da feature-alvo e atualizar o import. |
| `FMA_DEPENDENCY_CYCLE` | Importação mútua entre dois módulos | Extrair contrato compartilhado para `platform` ou inverter fluxo no composition root (`app`). |

## 4. Segurança e Privilégio Mínimo
- Não introduzir exceções em `fma.config.json` sem `id`, `justification`, `owner` e `reviewDate`.
- Não mover arquivos apenas para simular visualmente uma árvore FMA sem preservar contratos públicos.

## 5. Referências e Recursos Relacionados
- Manifesto declarativo `fma.config.json` na raiz do projeto.
- Verificador determinístico `scripts/verify-boundaries.mjs`.
