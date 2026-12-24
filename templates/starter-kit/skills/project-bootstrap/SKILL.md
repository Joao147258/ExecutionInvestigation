---
name: project-bootstrap
description: >-
  Use esta skill quando precisar personalizar a estrutura inicial (scaffold) de um projeto
  criado pelo Starter Kit em modo planejamento, preservando arquivos managed e segredos.
---

# Bootstrap e Personalização de Projeto (Starter Kit)

## 1. Visão Geral e Entradas
- **Objetivo Operacional**: Personalizar arquivos `scaffold` de um projeto recém-inicializado via `starter-kit/init.mjs --apply` sem violar fronteiras `managed`.
- **Entradas Requeridas**: Projeto com `.dev-base-manifest.json` e `dev-base.config.json`.
- **Pré-condições**: Execução iniciada em modo planejamento (`--plan` antes de `--apply`).

## 2. Procedimento Passo a Passo
1. **Passo 1: Inspecionar Propriedade dos Arquivos**:
   - Ler `.dev-base-manifest.json` para distinguir `managedFiles` (gerenciados pelo Starter Kit) de arquivos `scaffold` (do consumidor).
2. **Passo 2: Definir Aplicações, FMA e Privacidade Local**:
   - Estruturar aplicações em `apps/<app>/src/` (`app/`, `platform/`, `features/`) e ajustar `fma.config.json` e `compose.yaml` (se módulo `containers` ativo).
   - Cada aplicação em `apps/<app>/` mantém seu próprio manifesto e lockfile.
   - Gravar planejamentos, rascunhos e evidências locais em `.local/` e configurar `.git/info/exclude` via `node scripts/setup-local-exclude.mjs --target . --apply` quando necessário.
3. **Passo 3: Validar Projeto Consumidor**:
   ```bash
   node scripts/verify-versioning.mjs --target .
   node scripts/verify-all.mjs --target . --profile consumer
   ```
   - Confirmar `status: "PASS"` em configuração, fronteiras FMA, versionamento, código, portabilidade, segurança e documentação.

## 3. Matriz de Erros e Recuperação
| Falha / Sintoma Comum | Causa Raiz Provável | Procedimento de Correção |
| :--- | :--- | :--- |
| `LOCAL_MODIFICATION_DETECTED` | Arquivo `managed` editado manualmente | Reverter edição local ou restaurar backup via `--rollback <backupId>`. |
| `PERSONAL_PATH` | Caminho `/home/<user>/` inserido em config/doc | Substituir por caminho relativo ou variável de ambiente. |

## 4. Segurança e Privilégio Mínimo
- Proibido editar arquivos listados em `managedFiles` de `.dev-base-manifest.json`.
- Proibido gravar segredos, tokens ou caminhos pessoais absolutos em `compose.yaml`, `sandbox/sbxenv.yaml` ou `AGENTS.md`.

## 5. Referências e Recursos Relacionados
- `scripts/starter-kit/init.mjs` e `scripts/verify-all.mjs`.
