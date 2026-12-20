# Guia de Quality Gates

## Perfis Disponíveis

```bash
node scripts/verify-all.mjs --target . --profile fast
node scripts/verify-all.mjs --target . --profile full
node scripts/verify-all.mjs --target . --profile release
node scripts/verify-all.mjs --target /caminho/consumidor --profile consumer
```

## Tabela dos 12 Gates

| ID | Script Individual | Responsabilidade |
| :--- | :--- | :--- |
| `QG-CFG` | `verify-config.mjs` | Integridade de `execution-history.config.json`, `dev-base.config.json`, `fma.config.json`. |
| `QG-ARCH` | `verify-boundaries.mjs` | Conformidade FMA, ciclos, bypasses, aliases e exceções. |
| `QG-CODE` | `verify-code.mjs` | Sintaxe `.mjs` (`node --check`), `shellcheck` e `tsc --noEmit` (quando instalado). |
| `QG-BEH` | `node --test tests/*/*.test.mjs` | Suítes unitárias, integração, regressão e segurança. |
| `QG-DIST` | `verify-distributions.mjs` + `verify-template.mjs` | Integridade SHA-256 e inventário fechado de `dist/starter-kit/`. |
| `QG-PORT` | `verify-portability.mjs` | Ausência de caminhos pessoais e vazamentos de harness. |
| `QG-SEC` | `verify-security.mjs` | Segredos, interpolação de shell insegura, `.env` e `gitleaks` (quando instalado). |
| `QG-DOCS` | `verify-docs.mjs` | Documentos obrigatórios e resolução de links internos. |
| `QG-CONT` | `verify-containers.mjs` | `docker compose config --quiet`, regras de `Dockerfile` e `sbxenv.yaml`. |
| `QG-CONS` | `tests/integration/starter-kit-composable.test.mjs` | Instalação, atualização, rollback e validação em consumidores sintéticos. |
| `QG-HARN` | `verify-harness.mjs` | Contratos de agentes, skills e `.agents/hooks.json`. |
| `QG-PUB` | `verify-publication.mjs` | Governança pública, `.gitignore`, arquivos rastreados e verificação de `LICENSE`. |

## Semântica de Estados

- `PASS`: verificação executada e aprovada.
- `FAIL`: violação objetiva detectada.
- `BLOCKED`: pré-condição ausente (ex.: `compose.yaml` presente sem `docker compose`).
- `NOT_RUN`: ferramenta opcional não instalada (`tsc`, `gitleaks`, `sbx`) ou execução pulada.
- `NOT_APPLICABLE`: alvo não possui artefatos aplicáveis àquele gate.

No perfil `release`, qualquer gate com `FAIL`, `BLOCKED` ou `NOT_RUN` falha a execução.
