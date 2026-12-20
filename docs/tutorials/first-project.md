# Tutorial: Primeiro Projeto com Starter Kit

Neste tutorial você cria um projeto consumidor sintético com módulos `base`, `fma` e `validation` (auto-resolvido), valida sua arquitetura FMA e testa tanto um código válido quanto uma violação intencional.

## Pré-requisitos
- Starter Kit construído (`node scripts/build-starter-kit.mjs`).

## 1. Criar o diretório e planejar (`--plan`)

```bash
mkdir -p /tmp/ei-consumer-demo
node scripts/starter-kit/init.mjs \
  --target /tmp/ei-consumer-demo \
  --modules base,fma \
  --git-init \
  --plan
```
Observe no JSON retornado que `fma` resolve automaticamente `validation` em `autoAddedModules` e nenhum arquivo é escrito no disco durante `--plan`.

## 2. Aplicar o Starter Kit (`--apply`)

```bash
node scripts/starter-kit/init.mjs \
  --target /tmp/ei-consumer-demo \
  --modules base,fma \
  --git-init \
  --apply
```

## 3. Criar a estrutura inicial da aplicação (obrigatório antes de validar FMA)

O perfil padrão do `fma.config.json` distribuído espera arquivos em `apps/<app>/src/(app|platform|features)`. Sem arquivos nessa estrutura, `verify-boundaries.mjs` retorna `FMA_NO_FILES_ANALYZED` (nunca falso `PASS`).

Crie uma estrutura sintética válida:

```bash
mkdir -p /tmp/ei-consumer-demo/apps/api/src/app \
         /tmp/ei-consumer-demo/apps/api/src/platform \
         /tmp/ei-consumer-demo/apps/api/src/features/orders

cat <<'EOF' > /tmp/ei-consumer-demo/apps/api/src/platform/logger.mjs
export const log = (msg) => msg;
EOF

cat <<'EOF' > /tmp/ei-consumer-demo/apps/api/src/features/orders/internal.mjs
import { log } from '../../platform/logger.mjs';
export const createOrder = (id) => log(`order:${id}`);
EOF

cat <<'EOF' > /tmp/ei-consumer-demo/apps/api/src/features/orders/index.mjs
export { createOrder } from './internal.mjs';
EOF

cat <<'EOF' > /tmp/ei-consumer-demo/apps/api/src/app/main.mjs
import { createOrder } from '../features/orders/index.mjs';
export const run = () => createOrder('1');
EOF
```

## 4. Validar o consumidor válido

```bash
cd /tmp/ei-consumer-demo
node scripts/verify-all.mjs --target . --profile consumer
```
**Resultado esperado:** `"status": "PASS"`, com `QG-ARCH` validando 4 arquivos sem violações.

## 5. Testar uma violação intencional e corrigir

Altere `apps/api/src/app/main.mjs` para importar o arquivo interno `../features/orders/internal.mjs` em vez de `index.mjs`:

```bash
cat <<'EOF' > /tmp/ei-consumer-demo/apps/api/src/app/main.mjs
import { createOrder } from '../features/orders/internal.mjs';
export const run = () => createOrder('1');
EOF

node scripts/verify-boundaries.mjs --target .
```
**Resultado esperado:** `"status": "FAIL"` com regra `FMA_CROSS_FEATURE_INTERNAL` indicando arquivo, linha e orientação para importar via `index.mjs`.

## 6. Limpeza

```bash
rm -rf /tmp/ei-consumer-demo
```
