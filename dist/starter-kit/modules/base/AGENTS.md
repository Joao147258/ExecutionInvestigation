# AGENTS.md — Projeto

> Template inicial (`scaffold`). Personalize para as regras e aplicações deste repositório.

## 1. Fronteiras do Harness

- Aplicações residem isoladas em `apps/<app>/` com seus próprios manifestos e lockfiles.
- Arquivos de controle em `scripts/verify-*.mjs` e `tools/` são gerenciados pelo Starter Kit (`managed`) e não devem ser editados manualmente sem atualizar o manifesto.
- Nunca gravar caminhos pessoais absolutos (`/home/<user>/`, `/Users/<user>/`) ou credenciais em arquivos versionados.

## 2. Verificação

```bash
node scripts/verify-config.mjs --target .
node scripts/verify-portability.mjs --target .
node scripts/verify-boundaries.mjs --target .
```
