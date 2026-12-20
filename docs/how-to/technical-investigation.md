# Guia de Investigação Técnica

## Coleta Direcionada (`dev-base investigate collect`)

Coleta estado Git, `projectDoctor`, inventário de runtimes e ponteiros de sessões do `Execution History`, gravando **exclusivamente** em `--output-dir` sem alterar o repositório investigado:

```bash
node bin/dev-base.mjs investigate collect \
  --workspace /caminho/projeto-alvo \
  --topic falha-build \
  --output-dir /tmp/investigacoes
```

Saídas geradas em `/tmp/investigacoes/falha-build/`:
- `evidence.json`: evidências estruturadas e sanitizadas.
- `investigation.md`: rascunho estruturado com Evidências, Hipóteses, Reprodução e Verificação Final.

## Investigação Multi-Diretório (`eh-inspect`)

Para inspecionar múltiplos workspaces ou workspaces inacessíveis (`WORKSPACE_UNREACHABLE`):

```bash
node bin/eh-inspect.mjs --workspace /proj-a --workspace /proj-b --list
node bin/eh-inspect.mjs --project-id <id> --export <conversationId> --output-dir /tmp/export-eh
```
