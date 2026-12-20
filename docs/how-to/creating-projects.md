# Guia de Criação de Projetos (Starter Kit)

## 1. Planejar Antes de Aplicar

```bash
mkdir -p /tmp/meu-novo-projeto
node scripts/starter-kit/init.mjs \
  --target /tmp/meu-novo-projeto \
  --modules base,fma,validation \
  --git-init \
  --plan
```

Módulos disponíveis: `base`, `fma`, `containers`, `sandbox`, `validation`, `execution-history`.

## 2. Aplicar e Validar

```bash
node scripts/starter-kit/init.mjs \
  --target /tmp/meu-novo-projeto \
  --modules base,fma,validation \
  --git-init \
  --apply

cd /tmp/meu-novo-projeto
node scripts/verify-all.mjs --target . --profile consumer
```

## 3. Personalizar `scaffold`

Edite apenas arquivos `scaffold` (`AGENTS.md`, `README.md`, `fma.config.json`, `compose.yaml`, `apps/*`). Nunca edite arquivos `managed` listados em `.dev-base-manifest.json`.
