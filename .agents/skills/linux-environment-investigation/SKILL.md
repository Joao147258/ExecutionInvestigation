---
name: linux-environment-investigation
description: >-
  Use esta skill quando investigar runtimes locais, ~/.local/bin, XDG e higiene de
  ~/.gemini/ no ambiente Linux usando dev-base machine em modo somente leitura.
---

# Investigação do Ambiente Linux (`dev-base machine`)

## 1. Visão Geral e Entradas
- **Objetivo Operacional**: Coletar inventário de runtimes e auditar higiene de `~/.local/bin` e `~/.gemini/` sem modificar arquivos do host e sem vazar segredos.
- **Entradas Requeridas**: CLI `bin/dev-base.mjs`.
- **Pré-condições**: Runtime Node.js `>=24.0.0` em ambiente Linux.

## 2. Procedimento Passo a Passo
1. **Passo 1: Coletar Inventário de Runtimes**:
   ```bash
   node bin/dev-base.mjs machine inventory --json
   ```
2. **Passo 2: Executar Diagnóstico Sanitizado**:
   ```bash
   node bin/dev-base.mjs machine doctor --json
   ```
   - Inspecionar `warnings` (`LOCAL_BIN_NOT_IN_PATH`, `SBX_NOT_INSTALLED`, `BROKEN_SYMLINK`) e `errors` (`BASH_SYNTAX_ERROR`, `SENSITIVE_ENTRIES_IN_ALLOW_LIST`).
3. **Passo 3: Propor Ações Manuais Seguras**:
   - Classificar alterações em `~/.local/bin`, `~/.gemini/` ou `~/.zshrc` como Classe C (exigem aprovação humana explícita).

## 3. Matriz de Erros e Recuperação
| Falha / Sintoma Comum | Causa Raiz Provável | Procedimento de Correção |
| :--- | :--- | :--- |
| `BASH_SYNTAX_ERROR` | Erro de sintaxe em script de `~/.local/bin` | Inspecionar com `bash -n <script>` e solicitar autorização para corrigir. |
| `INSECURE_FILE_PERMISSIONS` | Arquivo de credencial com permissão de grupo/outros | Recomendar `chmod 600 <arquivo>` ao mantenedor. |

## 4. Segurança e Privilégio Mínimo
- Proibido editar `~/.local/bin`, `~/.gemini/` ou arquivos `rc` automaticamente.
- Proibido imprimir conteúdo de arquivos de credenciais.

## 5. Referências e Recursos Relacionados
- `tools/machine/README.md` e `bin/dev-base.mjs`.
