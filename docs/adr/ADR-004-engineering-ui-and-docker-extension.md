# ADR-004 — Separação da Engineering UI e Evolução da Extensão Docker Desktop

- **Status:** Aceito
- **Data:** 2026-12-24
- **Escopo:** `integrations/engineering-ui/`, `integrations/docker-desktop-extension/`, `fma.config.json`

## Contexto

A extensão opcional do Docker Desktop (`v0.2.0`) acoplava estado, renderização HTML e chamadas diretas a `window.ddClient.extension.host.cli` dentro de `ui/app.js`, além de permanecer fora das raízes verificadas por `fma.config.json`. Para suportar o acompanhamento da nova versão do `ExecutionInvestigation` e preparar o futuro painel nativo independente sem reescrever componentes visuais, tornou-se necessário desacoplar a camada de interface do ambiente hospedeiro.

## Decisão

1. **Extração da feature `integrations/engineering-ui/`:**
   - Registrada em `fma.config.json` como feature com entrypoint único (`index.mjs`), contendo contratos (`contracts/`), estado e controlador (`state/`), componentes puros (`components/`), visões (`views/`), tema (`theme/tokens.css`) e pré-visualização simulada (`preview/`).
   - Proibida qualquer referência a `window.ddClient`, APIs do Docker Desktop ou imports de `tools/*`, `bin/` ou `scripts/`.
2. **Padrão de Adaptadores (`EngineeringAdapter`):**
   - A extensão Docker Desktop atua como `app` em `fma.config.json`, fornecendo `adapters/docker-desktop-adapter.mjs` para traduzir o contrato da `engineering-ui` para `ie-labs-bridge.sh` + `host-bridge.mjs`.
3. **Preservação da stack nativa ESM + HTML + CSS:**
   - Apesar de a documentação oficial da Docker recomendar React e Material UI, optou-se por manter ESM puro e HTML/CSS nativos, evitando dependências externas, bundlers (Vite/Webpack) e complexidade de build, preservando portabilidade imediata para o modo de pré-visualização e futuro painel próprio.
4. **Empacotamento sem duplicação (`root: "ui"`):**
   - O `Dockerfile` utiliza o contexto `integrations/` e copia `docker-desktop-extension/ui`, `docker-desktop-extension/adapters` e `engineering-ui` sob `/ui/` na imagem `FROM scratch` (`USER 1000`), mantendo exatamente os mesmos caminhos relativos ESM no navegador, nos testes Node.js e dentro da WebView do Docker Desktop.

## Consequências

- **Positivas:** componentes visuais e lógica de estado/concorrência testáveis em Node.js e no navegador via `mock-adapter.mjs`; fronteiras verificadas automaticamente por `QG-ARCH`; zero duplicação de código no empacotamento.
- **Negativas / Trade-offs:** componentes visuais utilizam renderização declarativa baseada em strings HTML escapadas (`escapeHtml`), exigindo disciplina rigorosa contra XSS e atualização explícita de event listeners no adaptador hospedeiro.
