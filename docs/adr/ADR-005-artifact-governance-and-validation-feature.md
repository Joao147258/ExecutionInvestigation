# ADR-005 — Governança Determinística de Documentação, Skills, Agentes e Scripts (`tools/validation/`)

- **Status:** Aceito
- **Data:** 2026-12-24
- **Escopo:** `tools/validation/`, `validation.policy.json`, `scripts/verify-*.mjs`, `fma.config.json`

## Contexto

Os Quality Gates originais do `ExecutionInvestigation` verificavam links Markdown e frontmatter básico de skills/agentes, mas não auditavam cobertura de documentação inline (`@fileoverview`, JSDoc, `@param`, `@returns`, efeitos), consistência factual código-documentação, contratos operacionais de scripts, cobertura de arquivos `.js` em `QG-CODE` ou metaverificação dos próprios validadores.

## Decisão

1. **Feature dedicada `tools/validation/`:**
   - Registrada em `fma.config.json` com entrypoint único (`index.mjs`), separando validadores de governança de artefatos das primitivas transversais de `tools/platform/`.
2. **Política declarativa com baseline transparente (`validation.policy.json`):**
   - Adota `debtMode: "report-baseline"` e `strictPaths: ["tools/validation/"]` para impedir regressões nos novos módulos (auto-conformidade obrigatória com `0` violações) enquanto contabiliza dívida legada sem bloquear o restante do repositório de forma abrupta.
3. **Separação obrigatória entre verificação determinística e revisão semântica:**
   - Os validadores reportam `deterministicOnly: true` e `semanticReviewRequired: true`; aprovação estrutural de skills não é tratada como prova de eficácia comportamental de LLMs.
4. **Metaverificação (`QG-META`):**
   - Todo verificador crítico é testado contra mutações controladas em fixtures temporárias (`meta-runner.mjs`), comprovando que violações reais são bloqueadas.

## Consequências

- **Positivas:** visibilidade objetiva de cobertura documental, skills, scripts e cobertura tecnológica (`.mjs` + `.js` + `.sh`), integrável ao `TreeProject`, `Architecture Intelligence`, `Execution Pipeline` e extensão Docker Desktop (`dev:governance-report`).
- **Negativas / Trade-offs:** exige disciplina contínua de redução da dívida baseline (`DV-08`) para expandir gradualmente `strictPaths`.
