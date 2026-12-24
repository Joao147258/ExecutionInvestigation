---
name: docker-environment-management
description: >-
  Use esta skill quando configurar ou validar containers Docker (compose.yaml, Dockerfile)
  e sandboxes de agentes (sbxenv.yaml), garantindo isolamento e usuário não privilegiado.
---

# Gestão de Containers Docker e Sandboxes (`sbx`)

## 1. Visão Geral e Entradas
- **Objetivo Operacional**: Configurar e validar ambientes containerizados (`compose.yaml`, `Dockerfile`) e manifestos `sbxenv.yaml` sem confundir container convencional com sandbox de agente.
- **Entradas Requeridas**: Arquivos `compose.yaml`, `Dockerfile*`, `.dockerignore` e `sandbox/sbxenv.yaml`.
- **Pré-condições**: Docker Engine/Compose instalado para validação de runtime (ou classificação `BLOCKED`/`NOT_RUN` quando ausente).

## 2. Procedimento Passo a Passo
1. **Passo 1: Validar Sintaxe e Segurança do Compose**:
   ```bash
   docker compose -f compose.yaml config --quiet
   node scripts/verify-containers.mjs --target .
   ```
2. **Passo 2: Auditar Dockerfile e `.dockerignore`**:
   - Confirmar estágios separados (`deps`, `test`, `runtime`), imagem base pinada, `USER node` (não-root), `HEALTHCHECK` e ausência de segredos em `ENV`/`ARG`.
   - Confirmar `.dockerignore` excluindo `.git/`, `.env*`, `node_modules/`, `records/`, `sandbox/`.
3. **Passo 3: Separar Sandbox (`sbx`) de Container**:
   - Manter `sandbox/sbxenv.yaml` com `skills: readonly` e `writableEnvFiles: false`, sem montar `/var/run/docker.sock` ou `$HOME` completo.

## 3. Matriz de Erros e Recuperação
| Falha / Sintoma Comum | Causa Raiz Provável | Procedimento de Correção |
| :--- | :--- | :--- |
| `DOCKERFILE_NON_ROOT_USER_REQUIRED` | Ausência de `USER` não-root no estágio final | Adicionar `USER node` (ou usuário dedicado) antes de `CMD`. |
| `DOCKER_SOCKET_MOUNT_FORBIDDEN` | Montagem de `/var/run/docker.sock` no compose | Remover o bind do socket Docker para preservar isolamento do host. |

## 4. Segurança e Privilégio Mínimo
- Nunca montar `/var/run/docker.sock`, `~/.ssh`, `~/.gemini` ou `.env` de produção dentro de containers ou sandboxes.
- Não declarar homologação de runtime quando `docker` ou `sbx` estiver ausente (`BLOCKED`/`NOT_RUN`).

## 5. Referências e Recursos Relacionados
- `scripts/verify-containers.mjs` e `templates/starter-kit/modules/containers/`.
