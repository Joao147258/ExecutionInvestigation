# Extensão Opcional do Docker Desktop (`integrations/docker-desktop-extension/`)

Interface gráfica opcional (`v0.3.0`, contrato `v2.0`) construída sobre a biblioteca compartilhada [Engineering UI](../engineering-ui/README.md) para acompanhar o desenvolvimento do `ExecutionInvestigation`, diagnosticar o ambiente Linux/SBX e gerenciar laboratórios isolados via CLI `dev-base`.

## Arquitetura Atualizada (Desacoplada do SDK Docker)

```text
integrations/
├── engineering-ui/                          # Feature FMA pura (ESM + HTML/CSS nativos, sem ddClient)
│   ├── contracts/ (operations, waves, docs-registry)
│   ├── state/     (store, controller com TTL/coalescing/seq/STALE)
│   ├── components/ + views/ + theme/
│   └── preview/   (mock-adapter, index.html, serve.mjs)
└── docker-desktop-extension/                # App/Integration registrada em fma.config.json
    ├── adapters/docker-desktop-adapter.mjs  # Adapta window.ddClient.extension.host.cli
    ├── host/ie-labs-bridge.sh               # Wrapper POSIX sh portátil (DEV_BASE_REPO_ROOT / XDG / PATH)
    ├── host-bridge.mjs                      # Ponte segura v0.3.0 (28 operações, confinamento realpath)
    ├── ui/                                  # Shell HTML + app.js + shims state.js/renderers.js
    ├── Dockerfile + metadata.json           # Imagem FROM scratch (USER 1000)
```

## Matriz de Operações (Antes v0.2.0 → Depois v0.3.0)

- **Antes (v0.2.0):** 25 ações na allowlist, 17 consumidas na UI (8 desconectadas), `lab:verify` classificado como `read`, sem negociação de contrato e sem templates parametrizados.
- **Depois (v0.3.0):** **28 ações** registradas em [operations.mjs](../engineering-ui/contracts/operations.mjs) com classificação explícita de efeito (`read`, `verify`, `mutate`, `destructive`), todas conectadas na UI:
  - **Desenvolvimento (`3` novas):** `dev:project-baseline` (`read`), `dev:waves-status` (`read`), `dev:verify-fast` (`verify`).
  - **Conectadas na UI (`6` antes desconectadas):** `projects:doctor` (`verify`), `sandbox:status` (`read`), `lab:doctor` (`read`), `lab:verify` (`verify`), `lab:open` (`mutate` quando `apply: true`, `read` em dry-run), `lab:compare` (`read`).
  - **Parametrização v1.1:** `lab:plan` e `lab:create` aceitam `paramsFile` (confinado a `.local/laboratories/*.json`) e `params` tipados.

## Catálogo de Fontes Oficiais Docker

| Fonte / Tema | URL | Versão Aplicável | Aplicação Concreta | Limitação / Evidência |
|---|---|---|---|---|
| Extension SDK Architecture & `metadata.json` | `https://docs.docker.com/extensions/extensions-sdk/architecture/metadata/` | API `0.3.4` | `metadata.json` usa `ui.dashboard-tab.root: "ui"` e `src: "docker-desktop-extension/ui/index.html"` | Validado com `docker extension validate` |
| Host Binaries & `ExtensionHost` | `https://docs.docker.com/extensions/extensions-sdk/guides/invoke-host-binaries/` | Docker 29.9.3 | `docker-desktop-adapter.mjs` invoca `/linux/ie-labs-bridge.sh` via `ddClient.extension.host.cli.exec` | Socket do Desktop não ativo em CLI headless |
| Security Model | `https://docs.docker.com/extensions/extensions-sdk/architecture/security/` | Extensions SDK | Não confia apenas no sandbox do Desktop: allowlist, `assertConfinedPath`, `USER 1000` | Coberto por `extension-bridge-security.test.mjs` |
| Dev Helpers (`ui-source`, `debug`, `reset`) | `https://docs.docker.com/extensions/extensions-sdk/dev/test-debug/` | Docker CLI | `engineering-ui/preview/serve.mjs` permite iterar via navegador ou `docker extension dev ui-source` | Sem dependências externas (sem Vite) |
| Design Guidelines | `https://docs.docker.com/extensions/extensions-sdk/design/design-guidelines/` | Extensions SDK | Tokens dark/light, `:focus-visible` e layout responsivo em `theme/tokens.css` | Mantém stack ESM nativa (ver `ADR-004`) |
| SBX CLI | `https://docs.docker.com/reference/cli/sbx/` | `sbx v0.57.0` | `tools/sandbox/` e `tools/labs/` operam sobre `sbx` sem expor Docker socket | `QG-CONT` passa sem `/var/run/docker.sock` |

## Pré-visualização, Build e Desenvolvimento

1. **Pré-visualização independente no navegador (sem Docker Desktop):**
   ```bash
   node integrations/engineering-ui/preview/serve.mjs
   ```
   Abra `http://127.0.0.1:4173/engineering-ui/preview/index.html`.
2. **Configuração portátil da ponte no host:**
   Defina `DEV_BASE_REPO_ROOT` ou grave o caminho do repositório em `~/.config/execution-investigation/repo-root`.
3. **Build da imagem da extensão (contexto `integrations/`):**
   ```bash
   docker build -t local/execution-investigation-extension:0.3.0 -f integrations/docker-desktop-extension/Dockerfile integrations
   docker extension validate integrations/docker-desktop-extension/metadata.json
   ```
   *(Para depuração com Docker Desktop ativo: `docker extension dev ui-source <ext> http://127.0.0.1:4173` e `docker extension dev reset <ext>` ao finalizar.)*

## Pontos de Integração Futuros e Limitações
- **TreeProject (`Estrutura`):** exibe árvore preliminar derivada de `dev:project-baseline`; descoberta profunda e diff pertencem à futura feature `tools/tree-project`.
- **Architecture Intelligence (`Arquitetura`):** exibe camadas de `fma.config.json` e `QG-ARCH`; grafo e impacto pertencem à futura `tools/architecture`.
- **Execution Pipeline (`Implementações`):** exibe apenas sessões observadas até a implementação da futura `tools/execution-pipeline`.
