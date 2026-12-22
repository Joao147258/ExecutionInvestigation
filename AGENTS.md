# AGENTS.md — ExecutionInvestigation

**Escopo:** Base integrada de ferramentas determinísticas para investigação técnica, diagnóstico do ambiente Linux, gestão de projetos pessoais e Starter Kit composável (`Node.js >= 24.0.0`, ESM puro, zero dependências externas no runtime).

## 1. Fronteiras, Perfil FMA e Princípios

- **Independência de harness:** todas as ferramentas em `bin/` e `scripts/` operam diretamente no terminal sem LLM ou Antigravity CLI.
- **Perfil FMA (`fma.config.json`):**
  - `app`: `bin/` e `scripts/` (composition roots).
  - `platform`: `tools/platform/` (transversal; nunca importa de `tools/<feature>`, `scripts/` ou `bin/`).
  - `features`: `tools/execution-history/`, `tools/machine/`, `tools/projects/`, `tools/investigation/`, `tools/sandbox/`, `tools/launcher/` (consumo externo via `index.mjs`).
- **Zero caminhos pessoais ou segredos:** nunca gravar `/home/<user>/`, `/Users/<user>/`, `C:\Users\...`, tokens ou credenciais em código, manifestos ou templates distribuídos.
- **Preservar compatibilidade:** `bin/eh-inspect.mjs`, `bin/dev-base.mjs`, `scripts/history/*.mjs` e `execution-history.config.json` v1.0 mantêm contrato estável.
- **Registro obrigatório no Changelog:** toda alteração em `bin/`, `scripts/`, `tools/`, `templates/`, `package.json` ou `fma.config.json` deve ser registrada em `CHANGELOG.md` (sob `## [Não lançado]` ou seção de versão), validado mecanicamente por `QG-PUB` (`scripts/verify-publication.mjs`).
- **Separar observar, planejar e aplicar:**
  - Leitura (`doctor`, `list`, `verify`, `--plan`, `inventory`, `investigate collect`) nunca modifica os alvos investigados.
  - Mutações em projetos consumidores exigem `--plan` prévio e backup reversível.
  - Alterações fora deste repositório (ex.: `~/.local/bin`, `~/.gemini/`, `~/.zshrc`) são **Classe C** e exigem autorização humana explícita.

## 2. Classificação de Arquivos e Privacidade (`.local/` e `.git/info/exclude`)

- Antes de criar qualquer arquivo, determine seu escopo: **público/versionado** vs **local/privado**.
- Arquivos particulares (planejamentos internos, rascunhos, investigações, evidências, relatórios locais, configs pessoais) devem ser gravados diretamente em `.local/` (`planning/`, `drafts/`, `investigations/`, `evidence/`, `reports/`, `config/`, `tmp/`).
- **Proibido:**
  - Criar arquivos privados em diretórios públicos (`docs/`, `templates/`, `tools/`).
  - Usar `.gitignore` como inventário manual de arquivos pessoais; utilize `.local/` ou `node scripts/setup-local-exclude.mjs --target . --apply` (`.git/info/exclude`).
  - Usar `git add -f`, `assume-unchanged` ou `skip-worktree` para arquivos privados.
  - Desativar quality gates ou excluir arquivos locais do usuário sem autorização explícita.
- Valide mecanicamente com `node scripts/verify-versioning.mjs --target .`.

## 3. Verificações Obrigatórias

Antes de concluir alterações neste repositório:

```bash
node scripts/build-starter-kit.mjs
node scripts/verify-all.mjs --target . --profile full
node --test tests/*/*.test.mjs
```

## 4. Evidência Obrigatória

Relate apenas comandos efetivamente executados após a última edição, citando caminhos, exit codes e status (`PASS`, `FAIL`, `BLOCKED`, `NOT_RUN`, `NOT_APPLICABLE`).
