# Guia de Utilização

## Diagnóstico do Ambiente Linux e Projetos

```bash
# Inventário de runtimes e caminhos XDG/skills
node bin/dev-base.mjs machine inventory --json

# Auditoria sanitizada de ~/.local/bin e ~/.gemini/ (somente leitura)
node bin/dev-base.mjs machine doctor --json

# Escanear projetos e salvar catálogo em ~/.config/dev-base/projects.json
node bin/dev-base.mjs projects scan --root ~/projetos --save --json
node bin/dev-base.mjs projects list --json

# Diagnosticar um projeto específico
node bin/dev-base.mjs projects doctor --target /caminho/do/projeto --json
```

## Investigação de Históricos (`eh-inspect`)

```bash
node bin/eh-inspect.mjs --list-workspaces
node bin/eh-inspect.mjs --workspace /caminho/do/projeto --list
node bin/eh-inspect.mjs --workspace /caminho/do/projeto --export <conversationId> --output-dir /tmp/export-externa
```
