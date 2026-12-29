# Guia de Quality Gates

## Perfis Disponíveis (`scripts/verify-all.mjs`)

| Perfil | Finalidade | Gates Executados |
| :--- | :--- | :--- |
| `fast` | Validação rápida no ciclo local | `QG-CFG`, `QG-ARCH`, `QG-CODE`, `QG-PORT`, `QG-SEC`, `QG-VER` |
| `full` | Validação completa do repositório (inclui todas as suítes `tests/*`) | Todos os gates do repositório + `QG-BEH`, `QG-DIST`, `QG-DOCS`, `QG-CONT`, `QG-HARN`, `QG-PUB`, `QG-CONS` |
| `release` | Homologação estrita pré-publicação (`--skip-tests` proibido; inclui `--check-history`) | Mesmos do `full`, reprovando qualquer `FAIL`, `BLOCKED` ou `NOT_RUN` obrigatório |
| `consumer` | Validação de projeto consumidor do Starter Kit | `QG-CFG`, `QG-ARCH`, `QG-CODE`, `QG-PORT`, `QG-SEC`, `QG-VER`, `QG-DOCS`, `QG-CONT`, `QG-HARN` (+ `QG-INT` se `execution-history.config.json` existir) |
| `sandbox` | Validação focada em ambiente isolado (implica `--require-sbx`) | `QG-CFG`, `QG-ARCH`, `QG-CODE`, `QG-CONT`, `QG-PORT`, `QG-SEC` |

```bash
node scripts/verify-all.mjs --target . --profile fast
node scripts/verify-all.mjs --target . --profile full
node scripts/verify-all.mjs --target . --profile release
node scripts/verify-all.mjs --target . --profile sandbox
node scripts/verify-all.mjs --target /caminho/consumidor --profile consumer
```

Flags adicionais:
- `--require-sbx`: força `QG-CONT` a retornar `BLOCKED` (exit `1`) se o binário `sbx` não estiver disponível.
- `--delivery <all|core|inspector|template|machine|projects|investigation|consumer>`: modo legado mantido por retrocompatibilidade.
- `--skip-tests`: pula suítes em `fast`/`full`, mas é explicitamente bloqueado em `release`.

## Catálogo Canônico dos Quality Gates

| ID | Script / Origem | Responsabilidade | Obrigatório em |
| :--- | :--- | :--- | :--- |
| `QG-CFG` | `verify-config.mjs` | Integridade de `execution-history.config.json`, `dev-base.config.json`, `fma.config.json`. | Todos os perfis |
| `QG-ARCH` | `verify-boundaries.mjs` | Conformidade FMA, `features -> app`, `platform -> app/features`, ciclos, bypasses, aliases e exceções. | Todos os perfis |
| `QG-CODE` | `verify-code.mjs` | Sintaxe `.mjs` (`node --check`), `shellcheck` e `tsc --noEmit` (opcionais). | Todos os perfis |
| `QG-PORT` | `verify-portability.mjs` | Ausência de caminhos pessoais e vazamentos de harness. | Todos os perfis |
| `QG-SEC` | `verify-security.mjs` | Segredos, interpolação de shell insegura, `.env` e `gitleaks` (opcional). | Todos os perfis |
| `QG-VER` | `verify-versioning.mjs` | Política `.local/` + `.git/info/exclude`, `-z`, worktrees e histórico (`--check-history` em `release`). | `fast`, `full`, `release`, `consumer` |
| `QG-DOCS` | `verify-docs.mjs` | Documentos obrigatórios, links, âncoras `#fragment`, nomenclatura e correspondência de gates/features. | `full`, `release`, `consumer` |
| `QG-CONT` | `verify-containers.mjs` | `docker compose config --quiet`, regras de `Dockerfile` e `sbxenv.yaml`. | `full`, `release`, `consumer`, `sandbox` |
| `QG-HARN` | `verify-harness.mjs` | Contratos de agentes, skills e `.agents/hooks.json`. | `full`, `release`, `consumer` |
| `QG-PUB` | `verify-publication.mjs` | Governança pública, `.gitignore`, arquivos rastreados e aviso de `LICENSE` pendente. | `full`, `release` |
| `QG-DIST` | `verify-distributions.mjs` + `verify-template.mjs` | Integridade SHA-256 e inventário fechado de `dist/starter-kit/`. | `full`, `release` |
| `QG-BEH` | `node --test tests/*/*.test.mjs` | Descoberta e execução de todas as suítes em `tests/*` (incluindo `tests/sandbox`). | `full`, `release` |
| `QG-CONS` | `tests/integration/starter-kit-composable.test.mjs` | Instalação, atualização, rollback e validação em consumidores sintéticos. | `full`, `release` |
| `QG-INT` | `verify-integration.mjs` | Integração do `Execution History` no consumidor quando `execution-history.config.json` está presente. | `consumer` (condicional) |
| `QG-INLINE` | `verify-inline-docs.mjs` | Documentação inline (`DOC-001`..`DOC-010`: `@fileoverview`, JSDoc, `@param`, `@returns`, efeitos, placeholders) com baseline de dívida e `strictPaths`. | `full`, `release` |
| `QG-SKILL` | `verify-skills.mjs` | Integridade estrutural e contratual das skills por perfil (`SKL-001`..`SKL-014`), separada da avaliação comportamental LLM. | `full`, `release` |
| `QG-SCRIPT` | `verify-scripts.mjs` | Contratos operacionais, classificação, sintaxe e portabilidade de scripts (`SCR-001`..`SCR-010`). | `full`, `release` |
| `QG-CI` | `verify-workflows.mjs` | Portabilidade e segurança de workflows do GitHub Actions (`.github/workflows/*.{yml,yaml}`, `CI-001`..`CI-007`: bloqueio de caminhos pessoais/privados, SHA pinning, `permissions`, interpolação em `run:`, `self-hosted` e `timeout-minutes`). | `full`, `release` |
| `QG-META` | `verify-meta.mjs` | Metaverificação determinística com fixtures sintéticas comprovando detecção de violações reais. | `full`, `release` |

## Semântica de Estados

- `PASS`: verificação executada e aprovada.
- `FAIL`: violação objetiva detectada.
- `BLOCKED`: pré-condição ausente (ex.: perfil inválido, `compose.yaml` sem `docker compose`, `--require-sbx` sem `sbx`).
- `NOT_RUN`: ferramenta opcional não instalada (`tsc`, `gitleaks`, `sbx`) ou execução pulada. Sempre listado em `optionalToolsNotRun` e nunca contabilizado como aprovação da ferramenta ausente.
- `NOT_APPLICABLE`: alvo não possui artefatos aplicáveis àquele gate.
