# ADR-002: Motor de Verificação FMA e Ferramentas Auxiliares de Desenvolvimento

- **Status:** Aceita
- **Data:** 2026-12-20

## Contexto

O verificador anterior (`scripts/verify-boundaries.mjs`) usava expressões regulares simples para extrair imports relativos, ignorava aliases `tsconfig.json`, não detectava ciclos, aceitava qualquer `sub/index.mjs` como interface pública e retornava `NOT_APPLICABLE` sem falhar quando nenhum arquivo era analisado com config presente.

## Alternativas Avaliadas para Análise Arquitetural

| Critério | Verificador Nativo (Lexer + Grafo em `fma-verifier.mjs`) | TypeScript Compiler API (`typescript`) | Dependency Cruiser (`dependency-cruiser`) |
| :--- | :--- | :--- | :--- |
| **Precisão sintática** | Alta para ESM/CJS/dynamic/reexport (ignora comentários e strings via tokenizador léxico). | Máxima (AST completa TS/JS). | Alta (usa parsers JS/TS). |
| **Dependências externas no runtime** | **Zero** (Node.js ESM puro). | Exige pacote `typescript` instalado. | Exige árvore grande de `node_modules`. |
| **Execução offline e portabilidade em consumidores** | Imediata em qualquer ambiente com Node 24+, inclusive sem `npm install`. | Requer `npm install` no consumidor. | Requer `npm install` no consumidor. |
| **Desempenho** | ~15–60ms para repositórios médios. | Centenas de ms a segundos. | Centenas de ms a segundos. |
| **Manutenção** | Baixa/média (tokenizador focado apenas em dependências). | Baixa (mantido pela Microsoft). | Baixa (mantido pela comunidade). |

## Decisão

1. **Motor FMA nativo declarativo (`tools/platform/fma-verifier.mjs` + `fma.config.json`):** garante zero dependências externas no núcleo e nos projetos consumidores do Starter Kit, cobrindo ciclos, `platform -> features`, acesso interno entre features, reexportações de bypass, imports dinâmicos, CJS, aliases `tsconfig.json`, `#imports`, `import type` e exceções com expiração.
2. **TypeScript (`tsconfig.json` com `allowJs: true`, `checkJs: true`, `noEmit: true`):** adotado como ferramenta auxiliar opcional de desenvolvimento (sem migrar `.mjs` para `.ts`, preservando execução direta no Node 24 sem etapa de transpilação).
3. **Ferramentas auxiliares externas (`ShellCheck`, `Docker Compose`, `Gitleaks`, `ESLint`, `Hadolint`, `Stryker`):** integradas de forma opcional e transparente. Quando ausentes no ambiente (`NOT_RUN`), não quebram a execução básica do núcleo, mas **não** são contabilizadas como aprovadas e bloqueiam perfis estritos quando obrigatórias.

## Consequências

- Zero dependência npm no runtime principal e no Starter Kit distribuído.
- Qualquer consumidor sem `node_modules` executa `verify-boundaries.mjs` e `verify-all.mjs --profile consumer` offline.
- Limitações conhecidas de imports dinâmicos não literais (`import(expr)`) são reportadas explicitamente pela política `dynamicImportPolicy`, nunca silenciadas.
