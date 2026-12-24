# Feature `tools/validation/`

Feature FMA responsável pela governança determinística de documentação inline, consistência documentação-código, skills, harness, scripts operacionais e metaverificação.

## Responsabilidades
- **Política Declarativa (`validation.policy.json`):** define `strictPaths`, modo de dívida baseline (`report-baseline`) e cobertura tecnológica declarada.
- **Documentação Inline (`QG-INLINE` / `DOC-001`..`DOC-010`):** valida `@fileoverview`, JSDoc em exportações públicas, correspondência de `@param`/`@returns`, efeitos colaterais e placeholders.
- **Consistência Documental (`CONS-001`..`CONS-004`):** verifica cobertura de `README.md` de features, Quality Gates e comandos CLI.
- **Skills e Harness (`QG-SKILL` / `SKL-001`..`SKL-014` e `QG-HARN`):** valida estrutura por perfil, links, scripts referenciados, ausência de caminhos pessoais e `AGENTS.md`.
- **Scripts (`QG-SCRIPT` / `SCR-001`..`SCR-010`):** classifica scripts (`entrypoint`, `wrapper`, `hook`, `build`, `verifier`, `utility`) e valida responsabilidade, sintaxe e portabilidade.
- **Metaverificação (`QG-META`):** comprova por fixtures sintéticas que os verificadores detectam violações reais.

## Contratos Públicos
Consumir exclusivamente via `tools/validation/index.mjs`:
- `validateInlineDocumentation({ target, strict, files })`
- `validateDocumentationConsistency({ target })`
- `validateSkills({ target, skillRoots })`
- `validateHarnessGovernance({ target })`
- `validateScripts({ target, strict, files })`
- `runMetaverification()`
- `runGovernanceSummary({ target, includeMeta })`

## Limitações
- Verificações determinísticas não substituem revisão semântica de clareza ou utilidade didática (`semanticReviewRequired: true`).
- Aprovação estrutural de skills não comprova eficácia comportamental de LLMs (`behavioralEvaluation.status = "NOT_RUN"`).
