# `tools/tree-project/` — Representação Estrutural Determinística

Feature FMA responsável por descobrir, classificar e exportar a estrutura física observada de projetos de software em Node.js ESM puro, sem dependência de LLM ou regras específicas de arquitetura (FMA/DDD/Clean).

## Escopo Atual (MVP `TP-00`..`TP-03`)

- **Contratos (`contracts/model.mjs`):** `TREE_SCHEMA_VERSION`, `NODE_TYPES`, `DISCOVERY_MODES`, `RESOURCE_CLASSIFICATIONS`, `validateTreeOptions`.
- **Descoberta (`discovery/scanner.mjs`, `discovery/exclusions.mjs`):** varredura determinística nos modos `working-tree`, `versioned`, `scoped` e `summary`, com exclusão padrão de recursos privados (`.local/`, `.env`, `.lab-context-pointer.md`), proteção contra symlinks externos e cálculo determinístico de `structuralHash`.
- **Classificação (`classification/classifier.mjs`):** classificação física em 12 categorias (`source`, `test`, `documentation`, `configuration`, `contract`, `template`, `script`, `generated`, `dependency`, `integration`, `private`, `unknown`).
- **Exportação (`exporters/formatters.mjs`):** `formatTreeJson`, `formatTreeText` e `formatTreeMarkdown`.

## Uso via CLI (`dev-base`)

```bash
node bin/dev-base.mjs tree scan --target . --mode versioned --depth 3
node bin/dev-base.mjs tree show --target . --depth 2
node bin/dev-base.mjs tree export --target . --format markdown --output .local/reports/tree.md
```
