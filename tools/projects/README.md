# `tools/projects/` — Scanner, Catálogo XDG e Doctor de Projetos

## 1. Finalidade e Problema Resolvido
Descobre repositórios em raízes explícitas, detecta stacks e Git worktrees, mantém um catálogo local preservando `status` (`active` | `paused` | `archived`) e executa diagnóstico consolidado por projeto.

## 2. Responsabilidades e Limites
- **Faz:** escanear diretórios sem mutar alvos, distinguir worktrees secundários (`--git-common-dir` vs `--git-dir`), gravar catálogo atomicamente em `$XDG_CONFIG_HOME/dev-base/projects.json` e executar `runProjectDoctor`.
- **Nunca faz:** modificar os repositórios escaneados/diagnosticados nem sobrescrever `status: "paused"` ou `"archived"` durante re-scans.

## 3. Dependências e Contrato Público (`tools/projects/index.mjs`)
- **Dependências:** `tools/platform/index.mjs` e `git` CLI.
- **Exports públicos:** `scanProjectRoots`, `readProjectCatalog`, `saveProjectCatalog`, `resolveCatalogPath`, `runProjectDoctor`, `inspectGitState`.

## 4. Erros, Efeitos Colaterais e Limitações
- `scanProjectRoots` e `runProjectDoctor` são somente leitura. Apenas `saveProjectCatalog` escreve em `catalogPath` (via `writeFileAtomic`, modo `0o600`).
- Alvo inexistente retorna `status: "BLOCKED"` (`TARGET_NOT_FOUND`).

## 5. Exemplo Sintético e Validação
```bash
node bin/dev-base.mjs projects scan --root /tmp/meus-projetos --json
node bin/dev-base.mjs projects doctor --target . --json
node --test tests/projects/projects.test.mjs
```
