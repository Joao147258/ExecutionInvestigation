# `tools/tree-project/` — Representação Estrutural Determinística

Feature FMA responsável por descobrir, classificar e exportar a estrutura física observada de projetos de software em Node.js ESM puro, sem dependência de LLM ou regras específicas de arquitetura (FMA/DDD/Clean).

## Escopo Atual (`TP-00`..`TP-06`)

- **Contratos (`contracts/model.mjs`):** `TREE_SCHEMA_VERSION`, `NODE_TYPES`, `DISCOVERY_MODES`, `RESOURCE_CLASSIFICATIONS`, `validateTreeOptions`.
- **Descoberta (`discovery/scanner.mjs`, `discovery/exclusions.mjs`):** varredura determinística nos modos `working-tree`, `versioned`, `scoped` e `summary`, com exclusão padrão de recursos privados (`.local/`, `.env`, `.lab-context-pointer.md`), proteção contra symlinks externos e cálculo determinístico de `structuralHash`.
- **Classificação (`classification/classifier.mjs`):** classificação física em 12 categorias (`source`, `test`, `documentation`, `configuration`, `contract`, `template`, `script`, `generated`, `dependency`, `integration`, `private`, `unknown`).
- **Snapshots (`snapshots/store.mjs`, `TP-04`):** `createTreeSnapshot`, `saveTreeSnapshot`, `loadTreeSnapshot`, `listTreeSnapshots`.
- **Diff Estrutural (`diff/differ.mjs`, `TP-05`):** `diffTreeSnapshots` (adições, remoções, modificações e detecção de movimentações por `contentHash` ou `name+size`).
- **Consultas e Projeções (`query/querier.mjs`, `TP-06`):** `queryProjectTree` e `projectPlannedTree` (projeção não mutante `perspective: 'planned'`).
- **Exportação (`exporters/formatters.mjs`):** `formatTreeJson`, `formatTreeText`, `formatTreeMarkdown`, `formatTreeDiffText`, `formatTreeDiffMarkdown`.

## Uso via CLI (`dev-base`)

```bash
node bin/dev-base.mjs tree scan --target . --mode versioned --depth 3
node bin/dev-base.mjs tree show --target . --depth 2
node bin/dev-base.mjs tree export --target . --format markdown --output .local/reports/tree.md
node bin/dev-base.mjs tree snapshot --target . --label baseline --hashes
node bin/dev-base.mjs tree snapshots --target .
node bin/dev-base.mjs tree diff --base <snapshotId> --to latest --format markdown
node bin/dev-base.mjs tree query --target . --classification source --ext .mjs
```
