# Contexto do Sistema

O `ExecutionInvestigation` opera como uma caixa de ferramentas CLI offline e um distribuidor de capacidades (`dist/starter-kit/`), posicionado entre o operador (desenvolvedor ou agente de IA), os repositórios investigados e as ferramentas opcionais do sistema operacional.

```mermaid
flowchart LR
  User["Desenvolvedor / Agente de IA"] --> CLI["CLIs (dev-base / eh-inspect) & Scripts"]
  CLI --> Target["Workspace Alvo (somente leitura na investigação)"]
  CLI --> ExtOut["Diretório Externo (--output-dir) / Central Privada"]
  CLI --> XDG["Estado XDG ($XDG_CONFIG_HOME / $XDG_STATE_HOME)"]
  CLI -. "opcional" .-> External["Git / Docker Compose / sbx / ShellCheck / tsc / Gitleaks"]
  Starter["Starter Kit (dist/starter-kit/)"] -. "cópia controlada (--plan/--apply)" .-> Consumer["Projeto Consumidor Autônomo"]
```

## Fronteiras do Contexto

- **Entrada:** comandos CLI, manifestos (`fma.config.json`, `execution-history.config.json`, `sbxenv.yaml`), workspaces Git e diretórios autorizados.
- **Saída:** relatórios JSON estruturados em `stdout`, artefatos externos sanitizados (`evidence.json`, `investigation.md`), exportações de histórico e distribuição Starter Kit.
- **Não-objetivo:** não atua como servidor contínuo, daemon de rede ou dependência de runtime em produção dos projetos consumidores.
