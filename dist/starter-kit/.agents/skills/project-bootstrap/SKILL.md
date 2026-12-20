---
name: project-bootstrap
description: "Personalizar a estrutura inicial (scaffold) de um projeto recém-criado pelo Starter Kit em modo planejamento, sem alterar arquivos managed ou gravar segredos."
---

# Project Bootstrap

## Finalidade

Conduzir a personalização inicial de um projeto criado via Starter Kit (`init.mjs --apply`), definindo aplicações em `apps/`, profundidade FMA, containers (`compose.yaml` / `Dockerfile`) e documentação inicial.

## Pré-condições e Entradas

- Projeto inicializado com `scripts/starter-kit/init.mjs --apply`.
- Execução iniciada em modo planejamento (`--mode plan`), lendo `AGENTS.md` e `.dev-base-manifest.json` do projeto.

## Procedimento

1. Ler `.dev-base-manifest.json` para identificar quais arquivos são `scaffold` e quais são `managed`.
2. Entrevistar o usuário sobre:
   - Aplicações necessárias dentro de `apps/` (ex.: `api`, `cli`, `web`).
   - Stack, runtime e versão de cada aplicação.
   - Serviços auxiliares (banco, cache) e portas locais.
   - Profundidade desejada da FMA (`src/app`, `src/platform`, `src/features`).
3. Propor o plano de personalização restrito aos arquivos `scaffold` (`AGENTS.md`, `README.md`, `compose.yaml`, `apps/<app>/*`, `docs/*`, `sandbox/sbxenv.yaml`).
4. Após aprovação, aplicar as edições apenas em arquivos `scaffold` e validar executando:
   - `node scripts/verify-all.mjs --target . --delivery consumer` (ou `verify-boundaries.mjs` / `verify-config.mjs` / `verify-portability.mjs`).

## Limites Obrigatórios

- **Proibido** editar arquivos classificados como `managed` em `.dev-base-manifest.json`.
- **Proibido** gravar segredos, tokens ou caminhos pessoais absolutos (`/home/<user>/`) em `compose.yaml`, `sandbox/sbxenv.yaml`, `AGENTS.md` ou manifestos.
- **Proibido** criar dependências compartilhadas na raiz do harness; cada aplicação em `apps/<app>/` mantém seu próprio manifesto e lockfile.
