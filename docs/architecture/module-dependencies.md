# Dependências entre Módulos e Grafo FMA

No código-fonte do `ExecutionInvestigation`, a arquitetura física segue o perfil `cli-distribution-tooling` definido em [fma.config.json](../../fma.config.json):

```mermaid
flowchart TB
  App["app: bin/ & scripts/"]
  EH["feature: execution-history (index.mjs)"]
  Mach["feature: machine (index.mjs)"]
  Proj["feature: projects (index.mjs)"]
  Inv["feature: investigation (index.mjs)"]
  Sbx["feature: sandbox (index.mjs)"]
  Plat["platform: tools/platform/ (index.mjs)"]

  App --> EH
  App --> Mach
  App --> Proj
  App --> Inv
  App --> Sbx
  App --> Plat

  Inv --> EH
  Inv --> Mach
  Inv --> Proj
  Inv --> Plat

  EH --> Plat
  Mach --> Plat
  Proj --> Plat
  Sbx --> Plat
```

## Regras Verificadas pelo `fma-verifier.mjs`

| Regra | Significado | Estado |
| :--- | :--- | :--- |
| `FMA_PLATFORM_TO_FEATURE` | `tools/platform/` nunca importa features. | Ativa |
| `FMA_PLATFORM_TO_APP` | `tools/platform/` nunca importa `bin/` ou `scripts/`. | Ativa |
| `FMA_FEATURE_TO_APP` | Features nunca importam `bin/` ou `scripts/`. | Ativa |
| `FMA_CROSS_FEATURE_INTERNAL` | Import entre features (ou `app -> feature`) deve usar `index.mjs`. | Ativa (`enforceAppUsesFeatureEntrypoint: true`) |
| `FMA_REEXPORT_BYPASS` | Proíbe reexportar arquivos internos de outra feature. | Ativa |
| `FMA_DEPENDENCY_CYCLE` | Proíbe ciclos no grafo de dependências (DFS). | Ativa |
| `FMA_DYNAMIC_IMPORT_UNANALYZABLE` | Bloqueia `import(expr)` / `require(expr)` não literais. | Ativa (`error`) |
| `FMA_NO_FILES_ANALYZED` | Impede falso `PASS` se nenhum arquivo casar com a config. | Ativa |
