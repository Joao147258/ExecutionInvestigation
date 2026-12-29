# Templates de Laboratórios Configuráveis (`tools/labs/templates/`)

Este diretório organiza as definições públicas e perfis reutilizáveis para provisionamento de laboratórios isolados via `tools/labs/` (`node bin/dev-base.mjs lab ...`). Os schemas JSON ficam em [../contracts/](../contracts/).

## Estrutura por Unidade de Laboratório

- `../contracts/`
  - [../contracts/lab-template.schema.json](../contracts/lab-template.schema.json) — Schema JSON v1.0 / v1.1 tipado para declaração de laboratórios.
  - [../contracts/commandlocal-profile.schema.json](../contracts/commandlocal-profile.schema.json) — Schema JSON para perfis de CommandLocals.
- `single-repo-development/`
  - [single-repo-development/single-repo-development.lab.json](single-repo-development/single-repo-development.lab.json) — Template v1.1 para desenvolvimento isolado e persistente de um único repositório com reconstrução via LCP, perfis reutilizáveis e CommandLocals dinâmicos.
- `multi-project-merge/`
  - [multi-project-merge/multi-project-merge.lab.json](multi-project-merge/multi-project-merge.lab.json) — Template v1.0 com 1 projeto principal submetido a merge experimental e 2 projetos consumidores independentes.
- `shared/profiles/`
  - `commandlocals/host/` — CommandLocals executados no host (iniciar/abrir laboratório).
  - `commandlocals/sandbox/` — CommandLocals instalados dentro da sandbox (`core`, `antigravity`, `execution-investigation`).
  - `configurations/` — Perfis de configuração isolada (`development`, `isolated-agent`).
  - `validation/` — Perfis de validação (`runtime`, `execution-investigation`).

## Regras de Portabilidade e Segurança

- Templates públicos nunca devem conter caminhos pessoais (`/home/...`), credenciais ou nomes de projetos privados.
- `transferPolicy.writableEnvFiles` deve ser `false` e `transferPolicy.excludeSecrets` deve ser `true`.
- `agent.inheritHostGlobals` deve ser `false` (o agente dentro da sandbox não herda `.gemini`, `.ambiente`, credenciais ou sessões do host).
