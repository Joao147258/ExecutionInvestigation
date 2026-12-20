# Dados e Armazenamento

## 1. Classificação de Dados

| Categoria | Localização | Versionamento |
| :--- | :--- | :--- |
| **Código público e templates** | `bin/`, `scripts/`, `tools/`, `templates/`, `docs/`, `sandbox/`, `lab/` | Versionado no Git |
| **Distribuição gerada** | `dist/starter-kit/` | Gerado por `build-starter-kit.mjs` (SHA-256) |
| **Artefatos privados locais** | `.local/` (`planning/`, `drafts/`, `investigations/`, `evidence/`, `reports/`, `config/`, `tmp/`) | Ignorado via `.gitignore` |
| **Exclusões particulares de máquina** | `.git/info/exclude` (ou `commondir/info/exclude` em worktrees) | Local por repositório/worktree |
| **Catálogo de projetos** | `$XDG_CONFIG_HOME/dev-base/projects.json` | Local do usuário |
| **Backups do Starter Kit** | `$XDG_STATE_HOME/dev-base/backups/<slug>/<backupId>/` | Local do usuário (`0700`/`0600`) |
| **Central privada Execution History** | `~/Documentos/ExecutionHistory/<directoryKey>/` (ou `EH_CENTRAL_DIR`) | Local privado |
| **Espelho local opcional** | `records/execution-history/` | Ignorado pelo Git |

## 2. Atomicidade e Durabilidade

- `writeFileAtomic` cria arquivo temporário irmão no mesmo diretório e substitui via `fs.renameSync` (substituição atômica no namespace POSIX).
- Quando `durable: true` é passado, executa `fs.fsyncSync` no descritor antes do `renameSync`.
- Sem `durable: true`, `renameSync` garante atomicidade de conteúdo, mas não durabilidade integral em queda de energia.
