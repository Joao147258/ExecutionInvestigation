# Guia de Criação de Projetos (Starter Kit)

## 1. Planejar Antes de Aplicar

```bash
mkdir -p /tmp/meu-novo-projeto
node scripts/starter-kit/init.mjs \
  --target /tmp/meu-novo-projeto \
  --modules base,fma \
  --git-init \
  --plan
```

Módulos disponíveis: `base`, `fma`, `containers`, `sandbox`, `validation`, `execution-history`.
Dependências entre módulos (`fma`, `sandbox`, `execution-history` -> `validation`) são resolvidas automaticamente.

## 2. Aplicar e Criar Estrutura Inicial da Aplicação

```bash
node scripts/starter-kit/init.mjs \
  --target /tmp/meu-novo-projeto \
  --modules base,fma \
  --git-init \
  --apply
```

O `fma.config.json` distribuído pelo módulo `fma` espera código-fonte em `apps/<app>/src/(app|platform|features)`. Sem arquivos nessa estrutura, `verify-boundaries.mjs` falha com `FMA_NO_FILES_ANALYZED` (para evitar falso `PASS`). Crie a estrutura inicial antes de rodar `--profile consumer`:

```bash
mkdir -p /tmp/meu-novo-projeto/apps/api/src/app \
         /tmp/meu-novo-projeto/apps/api/src/platform \
         /tmp/meu-novo-projeto/apps/api/src/features/core

printf 'export const log = (m) => m;\n' > /tmp/meu-novo-projeto/apps/api/src/platform/logger.mjs
printf 'export const ok = true;\n' > /tmp/meu-novo-projeto/apps/api/src/features/core/index.mjs
printf 'import { ok } from "../features/core/index.mjs";\nexport { ok };\n' > /tmp/meu-novo-projeto/apps/api/src/app/main.mjs
```

## 3. Validar e Personalizar `scaffold`

```bash
cd /tmp/meu-novo-projeto
node scripts/verify-all.mjs --target . --profile consumer
```

Edite apenas arquivos `scaffold` (`AGENTS.md`, `README.md`, `fma.config.json`, `compose.yaml`, `apps/*`). Nunca edite arquivos `managed` listados em `.dev-base-manifest.json`. Para um passo a passo completo com exemplo válido e violação intencional, consulte [Primeiro Projeto com Starter Kit](../tutorials/first-project.md).
