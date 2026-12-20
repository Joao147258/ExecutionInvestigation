# `tools/investigation/` — Coleta Direcionada de Evidências Técnicas

## 1. Finalidade e Problema Resolvido
Agrega evidências de Git, `projectDoctor`, inventário de runtimes e ponteiros do `Execution History` em um pacote sanitizado (`evidence.json` + `investigation.md`) gravado fora do workspace investigado.

## 2. Responsabilidades e Limites
- **Faz:** coletar evidências em modo somente leitura no alvo (`noMirror: true`), sanitizar segredos via `sanitizeValue`, validar `--topic` contra path traversal (`validateSafeSlug` + `assertConfinedPath`) e gravar atomicamente em `outputDir/<slug>/`.
- **Nunca faz:** gravar arquivos dentro do workspace investigado ou duplicar transcripts inteiros no relatório.

## 3. Dependências e Contrato Público (`tools/investigation/index.mjs`)
- **Dependências:** `tools/platform/index.mjs`, `tools/execution-history/index.mjs`, `tools/machine/index.mjs`, `tools/projects/index.mjs`.
- **Exports públicos:** `collectInvestigationEvidence`, `writeInvestigationReport`.

## 4. Erros, Efeitos Colaterais e Garantias
- Escrita confinada estritamente a `outputDir/<slug>/` com permissões `0o700`/`0o600` e `writeFileAtomic`.
- Workspace inexistente retorna `status: "BLOCKED"` (`WORKSPACE_NOT_FOUND`).

## 5. Exemplo Sintético e Validação
```bash
node bin/dev-base.mjs investigate collect --workspace . --topic caso-teste --output-dir /tmp/ie-out
node --test tests/investigation/investigation.test.mjs
```
