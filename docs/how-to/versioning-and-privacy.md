# Política de Versionamento, Armazenamento Local e Privacidade

Este guia define onde cada categoria de arquivo deve ser armazenada, quando utilizar `.gitignore`, `.git/info/exclude` ou exclusões globais, e como validar a segurança antes de qualquer publicação.

## 1. Classificação de Arquivos

| Categoria | Tratamento | Localização |
| :--- | :--- | :--- |
| Código-fonte, testes, contratos FMA, agentes/skills portáteis | **Versionado** | `bin/`, `scripts/`, `tools/`, `tests/`, `.agents/`, `templates/` |
| Documentação pública e ADRs | **Versionada** | `README.md`, `docs/`, `tools/*/README.md` |
| Configurações compartilhadas e exemplos fictícios | **Versionadas** | `fma.config.json`, `tsconfig.json`, `.env.example` |
| Planejamentos internos, rascunhos, investigações, evidências, relatórios e configs locais | **Exclusivamente local** | `.local/` (`planning/`, `drafts/`, `investigations/`, `evidence/`, `reports/`, `config/`, `tmp/`) |
| Históricos de execução (`Execution History`) | **Exclusivamente local** | Central privada (`~/Documentos/ExecutionHistory/`) e `records/execution-history/` |
| Credenciais e chaves privadas | **Fora do repositório** | Cofre/XDG privado ou `.env` local não rastreado |
| Caches, logs e temporários | **Não versionados** | `node_modules/`, `coverage/`, `*.log`, `*.tmp` |

## 2. `.gitignore` vs `.git/info/exclude` vs Exclusões Globais

- **`.gitignore` (compartilhado e versionado):** regras universais do projeto (`.local/`, `records/execution-history/`, `.env`, `node_modules/`, `coverage/`, `*.log`, `*.tmp`), preservando `!.env.example` e evitando regras amplas como `*.md`, `*.json`, `dist/` ou `.agents/`.
- **`.git/info/exclude` (exclusivo da máquina local):** regras específicas do ambiente ou editor do mantenedor (ex.: `.vscode/settings.local.json`, `.idea/`, `*.local.*`).
  - Configure com segurança via:
    ```bash
    node scripts/setup-local-exclude.mjs --target . --plan
    node scripts/setup-local-exclude.mjs --target . --apply
    ```
  - **Importante:** regras em `.git/info/exclude` **não** são transferidas por `git clone`, e **Git worktrees compartilham** o mesmo arquivo `info/exclude` do repositório comum (`git rev-parse --git-path info/exclude`).
- **Exclusões globais (`core.excludesFile`):** apenas para preferências pessoais transversais do usuário fora do projeto. Nunca altere a configuração global automaticamente e nunca dependa dela para proteger arquivos privados do repositório.
- **Proibição:** nunca utilize `git update-index --assume-unchanged` ou `--skip-worktree` como mecanismo de privacidade.

## 3. Investigação e Remediação

- **Descobrir por que um arquivo é ignorado:**
  ```bash
  git check-ignore -v <caminho-do-arquivo>
  ```
- **Tratar arquivo privado já rastreado por engano:** uma regra no `.gitignore` **não** protege um arquivo já rastreado no índice Git. Remova do índice preservando o arquivo local:
  ```bash
  git rm --cached <caminho-do-arquivo>
  ```
  Se o arquivo contiver credenciais e já tiver sido commitado, realize **rotação/revogação imediata** junto ao provedor antes de avaliar qualquer limpeza de histórico.

## 4. Verificação Determinística

```bash
node scripts/verify-versioning.mjs --target .
node scripts/verify-versioning.mjs --target . --check-dist --check-history
node scripts/verify-all.mjs --target . --profile release
```

> **Limitação de auditoria:** `verify-versioning.mjs --check-history` audita os **caminhos** (`git log --all --format= --name-only -z`) presentes no histórico Git disponível, não o conteúdo completo de diffs antigos. Para varredura de conteúdo em histórico, utilize ferramentas dedicadas como `gitleaks` quando disponíveis e faça rotação/revogação imediata caso qualquer credencial seja detectada.

Em projetos criados pelo Starter Kit, `scripts/starter-kit/init.mjs --apply` distribui o `.gitignore` categorizado, configura `.git/info/exclude` quando há repositório Git e instala `setup-local-exclude.mjs` e `verify-versioning.mjs`.
