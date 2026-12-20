# `tools/machine/` — Inventário e Diagnóstico do Ambiente Linux

## 1. Finalidade e Problema Resolvido
Fornece inventário determinístico de runtimes e auditoria sanitizada de `~/.local/bin` e `~/.gemini/` em modo estritamente somente leitura, evitando diagnóstico manual sujeito a erro ou vazamento de credenciais.

## 2. Responsabilidades e Limites
- **Faz:** detectar versões de `node`, `git`, `docker`, `sbx`, `pnpm`, `python3`, `rustc`, `agy`; auditar symlinks quebrados, permissão de execução e sintaxe `bash -n` em `~/.local/bin`; checar permissões (`0o600`) e flags inseguras em `~/.gemini/` e shell rc.
- **Nunca faz:** modificar arquivos em `~/.local/bin`, `~/.gemini/`, `~/.zshrc` ou imprimir valores de tokens/chaves.

## 3. Dependências e Contrato Público (`tools/machine/index.mjs`)
- **Dependências:** módulos built-in do Node.js (zero dependências de outras features).
- **Exports públicos:** `collectMachineInventory`, `runMachineDoctor`, `auditLocalBin`, `auditGeminiHygiene`.

## 4. Erros, Efeitos Colaterais e Garantias
- Zero escrita em disco (100% somente leitura).
- Erros estruturais (`BASH_SYNTAX_ERROR`, `SENSITIVE_ENTRIES_IN_ALLOW_LIST`) retornam `status: "FAIL"`; ausência de ferramenta opcional (`SBX_NOT_INSTALLED`) gera `warnings`.

## 5. Exemplo Sintético e Validação
```bash
node bin/dev-base.mjs machine inventory --json
node bin/dev-base.mjs machine doctor --json
node --test tests/machine/machine.test.mjs
```
