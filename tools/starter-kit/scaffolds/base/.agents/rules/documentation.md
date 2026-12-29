---
trigger: model_decision
description: Padrão de documentação Diátaxis e registro de decisões arquiteturais (ADRs).
---

# Regras de Documentação

- Organize documentação em `docs/` seguindo Diátaxis:
  - `docs/tutorials/` — aprendizado guiado passo a passo.
  - `docs/how-to/` — receitas objetivas para resolver problemas específicos.
  - `docs/reference/` — contratos, flags, schemas e APIs exatas.
  - `docs/explanation/` — contexto, trade-offs e racional.
  - `docs/adr/` — Architecture Decision Records numerados (`0001-*.md`).
- Nunca inclua caminhos pessoais absolutos ou credenciais na documentação.
