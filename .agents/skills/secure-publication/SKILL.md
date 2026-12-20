---
name: secure-publication
description: >-
  Use esta skill quando auditar o repositório ExecutionInvestigation para publicação pública
  no GitHub, verificando segredos, histórico Git, portabilidade e governança.
---

# Auditoria de Publicação Segura no GitHub

## 1. Visão Geral e Entradas
- **Objetivo Operacional**: Garantir que working tree, índice Git, histórico, templates e `dist/starter-kit/` não exponham segredos, caminhos pessoais, históricos reais ou dados privados antes de publicar no GitHub.
- **Entradas Requeridas**: Repositório Git local e artefatos `CONTRIBUTING.md`, `SECURITY.md`, `CHANGELOG.md`.
- **Pré-condições**: Acesso de leitura ao repositório Git.

## 2. Procedimento Passo a Passo
1. **Passo 1: Executar Gates de Segurança, Versionamento, Portabilidade e Publicação**:
   ```bash
   node scripts/verify-security.mjs --target .
   node scripts/verify-versioning.mjs --target . --check-dist --check-history
   node scripts/verify-portability.mjs --target .
   node scripts/verify-publication.mjs --target .
   ```
2. **Passo 2: Auditar Histórico Git e Exclusões**:
   ```bash
   git ls-files -z | tr '\0' '\n' | grep -E '(records|\.local|\.env|secret|token)' || true
   git check-ignore -v .local/probe.tmp records/execution-history/probe.md .env || true
   ```
   - Confirmar que `.gitignore` e `.dockerignore` cobrem `.local/`, `records/execution-history/`, `.env*` (preservando `.env.example`), `output/` e `sources/`.
   - Garantir que regras específicas da máquina usem `.git/info/exclude` via `node scripts/setup-local-exclude.mjs --target . --plan`.
3. **Passo 3: Verificar Pendências Humanas**:
   - Confirmar se `LICENSE` foi escolhida pelo mantenedor (nunca escolher unilateralmente).
   - Executar `node scripts/verify-all.mjs --target . --profile release`.

## 3. Matriz de Erros e Recuperação
| Falha / Sintoma Comum | Causa Raiz Provável | Procedimento de Correção |
| :--- | :--- | :--- |
| `SENSITIVE_OR_RUNTIME_FILE_TRACKED` | Arquivo em `records/` ou `.env` rastreado no Git | Remover do índice com `git rm --cached` (e avaliar rotação se já commitado). |
| `PERSONAL_PATH` | Caminho `/home/<user>/` em doc ou template | Substituir por `<user>` ou caminho relativo. |

## 4. Segurança e Privilégio Mínimo
- Nunca executar `git push`, alterar visibilidade do repositório ou reescrever histórico Git sem autorização explícita.
- Nunca ecoar valores reais de tokens caso detectados.

## 5. Referências e Recursos Relacionados
- `docs/reference/publication-checklist.md`, `SECURITY.md` e `CONTRIBUTING.md`.
