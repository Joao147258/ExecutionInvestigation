# Checklist de Code Review — ExecutionInvestigation

> Uso exclusivo em auditoria read-only (`code-reviewer` / skill `code-review`).

## 1. Arquitetura FMA (`fma.config.json`)
- [ ] `tools/platform/` não importa de `tools/<feature>/`, `scripts/` ou `bin/`.
- [ ] Features em `tools/*/` consomem outras features exclusivamente via `<feature>/index.mjs`.
- [ ] `bin/` não importa de `scripts/` (regra alvo da Onda 2; não introduzir novos acoplamentos).
- [ ] Nenhum ciclo de importação nem bypass via reexportação interna.
- [ ] Novas features ou integrações estão declaradas em `fma.config.json`.

## 2. Runtime & Código (Node.js 24+ ESM Puro)
- [ ] Zero dependências externas em `package.json` (apenas built-ins `node:*` e primitivas do repo).
- [ ] Funções pequenas, coesas e determinísticas, sem lógica duplicada.
- [ ] Tratamento explícito de erros, entradas inválidas, arquivos ausentes e falhas de subprocesso.
- [ ] Operações de filesystem (`fs`) confinadas ao root autorizado, sem risco de path traversal (`../`).

## 3. Contratos CLI & Exit Codes
- [ ] Comandos seguem convenção de exit codes: `0` (`PASS`), `1` (`FAIL`), `2` (`BLOCKED`).
- [ ] Saída `--json` estruturada, estável e sem ruído no `stdout`.
- [ ] Separação preservada entre observar (`doctor`/`list`/`verify`), planejar (`--plan`) e aplicar (`--apply`/`--confirm`).

## 4. Documentação Inline (`QG-INLINE`) & Testes (`node:test`)
- [ ] Arquivos `.mjs` novos/alterados possuem `@fileoverview` e exports públicos possuem JSDoc com `@param` e `@returns`.
- [ ] Testes `node:test` cobrem cenários positivos e negativos (mutações inválidas / erros esperados).
- [ ] Testes não gravam caminhos pessoais literais em templates/fixtures que falhem fora da sandbox.

## 5. Segurança, Privacidade e Governança
- [ ] Zero caminhos pessoais (`/home/<user>/`, `/Users/<user>/`, `C:\Users\...`) ou segredos em código, docs ou templates.
- [ ] Arquivos privados permanecem isolados em `.local/`.
- [ ] Alterações públicas registradas em `CHANGELOG.md` sob `## [Não lançado]` (`QG-PUB`).
- [ ] `docs/contracts/status.current.json` atualizado quando aplicável ao bloco.
