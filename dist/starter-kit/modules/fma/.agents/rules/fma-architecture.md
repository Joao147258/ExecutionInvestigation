---
trigger: model_decision
description: Diretrizes de Feature Modular Architecture (FMA) para apps/<app>/src/.
---

# Arquitetura Modular por Features (FMA)

1. Cada aplicação reside em `apps/<app>/src/` com três camadas:
   - `src/app/`: bootstrap e composition root.
   - `src/platform/`: utilitários transversais (nunca importa de `features/`).
   - `src/features/<feature>/`: capacidades funcionais isoladas com fronteira explícita `index.*`.
2. Uma feature nunca importa arquivos internos de outra feature — apenas sua fronteira `index.*`.
3. Valide mecanicamente com `node scripts/verify-boundaries.mjs --target .`.
