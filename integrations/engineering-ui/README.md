# Engineering UI (`integrations/engineering-ui/`)

Biblioteca de interface compartilhada em **ESM puro + HTML/CSS nativos**, sem dependências externas e **desacoplada do SDK Docker Desktop**.

## Responsabilidades
- `contracts/operations.mjs`: catálogo formal das 28 operações, efeitos (`read`, `verify`, `mutate`, `destructive`), schemas, limites e negociação de contrato (`v1.0`/`v2.0`).
- `contracts/waves.mjs`: definição declarativa das Ondas 0–9 separando estado planejado, observado e verificado.
- `contracts/docs-registry.mjs`: documentação contextual inline por seção e catálogo de componentes.
- `state/store.mjs` e `state/controller.mjs`: estado imutável, cache com TTL, coalescing, controle de concorrência (`seq` + descarte `STALE`) e preservação de erros de mutação.
- `components/primitives.mjs` e `views/sections.mjs`: componentes puros com `escapeHtml` estrito e 13 seções operacionais.
- `theme/tokens.css`: tokens centralizados dark/light e acessibilidade (`:focus-visible`).
- `preview/`: modo de pré-visualização independente no navegador com `mock-adapter.mjs` e servidor estático mínimo (`serve.mjs`).

## Pré-visualização Independente
```bash
node integrations/engineering-ui/preview/serve.mjs
```
Acesse `http://127.0.0.1:4173/engineering-ui/preview/index.html` para testar cenários `ready`, `degraded`, `mutation-error`, `contract-mismatch` e `unavailable` sem Docker Desktop.
