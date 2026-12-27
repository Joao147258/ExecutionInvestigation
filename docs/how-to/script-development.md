# Guia de Desenvolvimento de Scripts

Este guia descreve como criar, classificar, testar e integrar scripts no `ExecutionInvestigation` em conformidade com a [Política Canônica de Governança de Scripts](../validation/script-governance-policy.md) e o contrato [script-governance.contract.json](../contracts/script-governance.contract.json).

---

## 1. Antes de Criar um Novo Script

1. Verifique se a capacidade já existe em `bin/`, `scripts/`, `tools/platform/` ou `tools/*`.
2. Defina a **categoria funcional** (`Validation`, `Testing`, `Security`, `Architecture`, `Governance`, `Provisioning`, `Operational`, `Diagnostic`, `Distribution`, `Homologation`) e o **escopo de execução** (`PORTABLE`, `LOCAL_ONLY`, `CI_ONLY`, `LAB_ONLY`, `ENVIRONMENT_SPECIFIC`).
3. Para lógicas complexas, extraia o núcleo para uma feature FMA em `tools/<feature>/` (expondo via `index.mjs`) e mantenha o arquivo em `scripts/` como wrapper fino.

---

## 2. Regras de Implementação Portável

- **Resolução dinâmica de caminhos (`REG-SCR-002`):**
  - Use `import.meta.url` (com `fileURLToPath` e `path.dirname`) para localizar o próprio módulo ou a raiz do repositório.
  - Aceite `--target <dir>` via `getArgValue` de `tools/platform/index.mjs` em vez de presumir `process.cwd()`.
  - Use `assertConfinedPath` e `writeFileAtomic` de `tools/platform/fs-safe.mjs` para operações em disco.
- **Zero caminhos particulares (`REG-SCR-001`):** nunca referencie `/home/<user>/`, `~/.ambiente`, `~/.gemini`, `~/.agents` ou `~/.local/bin` em scripts `PORTABLE` ou executados em CI.
- **Dependências específicas de ambiente:** quando o script for `LOCAL_ONLY`, `LAB_ONLY` ou `ENVIRONMENT_SPECIFIC`, declare explicitamente os pré-requisitos, variáveis de ambiente e limitações no contrato e no cabeçalho do arquivo.
- **Subprocessos seguros:** utilize `spawnSync(cmd, argsArray, { encoding: 'utf8', timeout })` sem interpolação de shell; defina timeouts proporcionais e limpe temporários (`os.tmpdir()`) em blocos `finally`.
- **Contratos de saída e erro:**
  - `0` para sucesso (`PASS`/`PASSED`), `1` para violação/falha (`FAIL`/`FAILED`), `2` para pré-condição ausente ou argumento inválido (`BLOCKED`/`ERROR`).
  - Validadores operam estritamente em modo somente leitura e nunca corrigem silenciosamente o problema detectado.
- **Documentação inline:** inclua `@fileoverview` em `.mjs`/`.js` ou cabeçalho descritivo `# ...` + `set -euo pipefail` em `.sh`.

---

## 3. Testes, Segurança e Metaverificação

1. **Testes unitários e negativos:** crie suítes `node:test` em `tests/<area>/` cobrindo cenários positivos, entradas inválidas, caminhos com espaços, symlinks, permissões e falhas de dependência (`REG-SCR-009`).
2. **Provisionamento explícito (`REG-SCR-004`):** crie estruturas temporárias isoladas em `os.tmpdir()` e nunca leia diretórios privados do desenvolvedor.
3. **Revisão de segurança:** valide ausência de segredos, *command injection*, *path traversal* e privilégios excessivos.
4. **Validação dos próprios validadores (`QG-META`):** se o script for um validador, adicione mutações negativas controladas em fixture isolada para comprovar que violações reais são bloqueadas (`verify-meta.mjs`).

---

## 4. Integração aos Quality Gates e Registro de Evidências

1. Registre os 19 metadados do script em [script-governance.contract.json](../contracts/script-governance.contract.json) e a alteração em [CHANGELOG.md](../../CHANGELOG.md).
2. Se for um verificador, integre-o ao perfil apropriado de `scripts/verify-all.mjs` e documente em [quality-gates.md](quality-gates.md).
3. Execute e registre evidências após a última edição:
   ```bash
   node scripts/verify-scripts.mjs --target .
   node scripts/verify-all.mjs --target . --profile full
   node --test tests/*/*.test.mjs
   ```
