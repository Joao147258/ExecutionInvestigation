# AGENTS.md — InvestigationExecute

**Escopo:** Base integrada de ferramentas determinísticas para investigação técnica, diagnóstico do ambiente Linux, gestão de projetos pessoais e Starter Kit composável (`Node.js >= 24.0.0`, ESM puro, zero dependências externas).

## 1. Fronteiras e Princípios

- **Independência de harness:** todas as ferramentas em `bin/` e `scripts/` operam diretamente no terminal sem LLM ou Antigravity CLI.
- **Zero caminhos pessoais ou segredos:** nunca gravar `/home/<user>/`, `/Users/<user>/`, `C:\Users\...`, tokens ou credenciais em código, manifestos ou templates distribuídos (`scripts/verify-portability.mjs` bloqueia).
- **Preservar compatibilidade:** `bin/eh-inspect.mjs`, `scripts/history/*.mjs` e `execution-history.config.json` v1.0 mantêm contrato estável.
- **Separar observar, planejar e aplicar:**
  - Leitura (`--doctor`, `--list`, `--verify`, `--plan`, `inventory`, `investigate collect`) nunca modifica os alvos investigados.
  - Mutações em projetos consumidores ou ambiente exigem `--plan` prévio e backup reversível.
  - Alterações fora deste repositório (ex.: `~/.local/bin`, `~/.gemini/`, `~/.zshrc`, `~/Documentos/Space`) são **Classe C** e exigem autorização humana explícita.

## 2. Verificações Obrigatórias

Antes de concluir alterações neste repositório:

```bash
node scripts/build-starter-kit.mjs
node scripts/verify-all.mjs --target .
node --test tests/*/*.test.mjs
```

## 3. Evidência Obrigatória

Relate apenas comandos efetivamente executados após a última edição, citando caminhos, exit codes e status (`PASS`, `FAIL`, `BLOCKED`, `NOT_RUN`).
