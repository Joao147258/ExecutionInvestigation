# Política Canônica de Governança de Scripts, Validações e Integração Contínua

Este documento é a fonte canônica de regras para criação, classificação, manutenção, execução e validação de scripts no `ExecutionInvestigation`. Sua representação estruturada reside em [script-governance.contract.json](../contracts/script-governance.contract.json).

> **Escopo desta etapa:** Preparação de regras, instruções, contratos, agents, skills e guias operacionais. Novos scripts e workflows de segurança serão implementados na etapa seguinte com base nesta política.

---

## 1. Relatório da Investigação Inicial

### 1.1 Organização Atual e Mecanismos Reaproveitados
A infraestrutura existente já provê bases sólidas que foram reaproveitadas integralmente, evitando uma segunda infraestrutura paralela:

| Capacidade | Localização Atual | Reaproveitamento na Governança |
| :--- | :--- | :--- |
| Orquestração de 18 Quality Gates | `scripts/verify-all.mjs` + `docs/how-to/quality-gates.md` | Mantido como orquestrador único (`fast`, `full`, `consumer`, `release`, `sandbox`) |
| Validação de contratos/sintaxe de scripts | `tools/validation/scripts/script-validator.mjs` (`QG-SCRIPT`, `SCR-001`..`SCR-010`) | Estendido futuramente para ler `script-governance.contract.json` e cobrir `sandbox/scripts/` |
| Política declarativa e relatórios | `validation.policy.json` + `tools/validation/contracts/policy.mjs` | Mantido como fonte de `debtMode`, `strictPaths`, `technologyCoverage` e envelope `buildValidationReport` |
| Portabilidade e segurança estática | `tools/platform/quality-checks.mjs` (`QG-PORT`, `QG-SEC`, `QG-CODE`, `QG-CONT`) | Base para detecção de caminhos pessoais, segredos e interpolação shell |
| Metaverificação negativa | `tools/validation/metaverification/meta-runner.mjs` (`QG-META`) | Mecanismo canônico para comprovar eficácia dos validadores |
| Descoberta de agents e skills | `.agents/agents/*.md`, `.agents/skills/<name>/SKILL.md`, `QG-HARN`, `QG-SKILL` e `capability-cli.mjs` | Convenção única suportada pelo Agent CLI e validada deterministicamente |
| Simulação de clone limpo e consumidor | `tests/integration/clean-clone.test.mjs`, `tests/integration/starter-kit-composable.test.mjs` | Base para `REG-SCR-003`, `REG-SCR-005` e `REG-SCR-007` |
| Primitivas seguras de filesystem | `tools/platform/fs-safe.mjs` (`assertConfinedPath`, `writeFileAtomic`, `assertExternalOutputDir`) | Base para `REG-SCR-002` e confinamento de saída |
| CI atual | `.github/workflows/ci.yml` | Já aplica `permissions: contents: read`, `persist-credentials: false`, Actions em SHA completo e `verify-all` |

### 1.2 Lacunas, Duplicidades e Divergências Encontradas
1. **Cobertura incompleta de `QG-SCRIPT`:** `collectScripts` em `tools/validation/scripts/script-validator.mjs` analisa `bin/`, `scripts/`, `integrations/docker-desktop-extension/host/` e `integrations/engineering-ui/preview/serve.mjs` (33 scripts), mas omite `sandbox/scripts/*` (5 scripts `.sh`/`.ps1`) e `integrations/docker-desktop-extension/host-bridge.mjs`.
2. **Classificação ortogonal ausente:** `validation.policy.json` classifica apenas por papel estrutural (`entrypoint`, `wrapper`, `hook`, `build`, `verifier`, `utility`), sem categoria funcional nem escopo de execução (`PORTABLE`, `LOCAL_ONLY`, `CI_ONLY`, `LAB_ONLY`, `ENVIRONMENT_SPECIFIC`).
3. **Acoplamento pendente em `bin/dev-base.mjs`:** ainda importa `../scripts/starter-kit/init.mjs` diretamente (invariante `entrypointsMustNotImportFrom` mapeada para a Onda 2).
4. **Divergência documental:** `scripts/README.md` mencionava 14 Quality Gates, enquanto `scripts/verify-all.mjs` já orquestra 18.
5. **Mapeamento de estados:** os validadores existentes emitem `PASS`, `FAIL`, `BLOCKED`, `NOT_RUN` e `NOT_APPLICABLE`, exigindo equivalência formal com os estados conceituais `PASSED`, `FAILED`, `ERROR`, `SKIPPED`, `NOT_APPLICABLE` e `UNSUPPORTED`.
6. **Lacunas de CI/segurança planejadas para a próxima etapa:** ausência de `.github/dependabot.yml`, `.github/CODEOWNERS` e rotinas dedicadas de SAST, auditoria de workflows, shellcheck/hadolint em CI e verificação de drift de `dist/starter-kit/`.

---

## 2. Regras Canônicas (`REG-SCR-001` .. `REG-SCR-009`)

| Regra | Título | Exigência Central |
| :--- | :--- | :--- |
| `REG-SCR-001` | Proibição de dependência da máquina do desenvolvedor | Scripts em CI ou `PORTABLE` jamais dependem de `/home/<user>/`, `~/.ambiente`, `~/.gemini`, `~/.agents`, `~/.local/bin`, arquivos ignorados pelo Git ou credenciais privadas. |
| `REG-SCR-002` | Resolução dinâmica de caminhos | Resolver caminhos pela raiz do repositório, `import.meta.url`, `--target`, variáveis de ambiente documentadas, `os.tmpdir()` ou `tools/platform/fs-safe.mjs`. Nunca presumir `process.cwd()` como raiz. |
| `REG-SCR-003` | Autossuficiência da CI | Executar a partir de checkout limpo com pré-requisitos explícitos, sem estado residual, configurações globais particulares ou dependência de cache para correção. |
| `REG-SCR-004` | Provisionamento explícito | Estruturas análogas às locais em testes devem ser criadas em diretórios temporários isolados; nunca acessar diretórios privados reais nem alterar a implementação só para o teste passar. |
| `REG-SCR-005` | Validação pela perspectiva do consumidor | Simular obtenção, instalação, provisionamento, configuração, descoberta, comandos públicos, uso, resultados, falhas, atualização e limpeza. |
| `REG-SCR-006` | Execução por interfaces públicas | Homologações executam preferencialmente CLI pública, CommandLocals provisionados, entrypoints `index.mjs`, adapters e artefatos distribuíveis. |
| `REG-SCR-007` | Independência da árvore de desenvolvimento | Testar `dist/starter-kit/` fora da árvore de desenvolvimento, validando entrypoints, ausência de acoplamento local e ausência de arquivos privados. |
| `REG-SCR-008` | Realismo proporcional | Distinguir teste unitário, contrato, integração simulada, integração real, E2E e homologação operacional. Nunca apresentar mock/simulação como validação real de infraestrutura ausente. |
| `REG-SCR-009` | Cenários obrigatórios | Cobrir ambiente limpo, diretórios diferentes, espaços/caracteres especiais, config ausente/inválida, permissões insuficientes, dependência ausente, interrupção, concorrência, reexecução, estado parcial, acesso fora do escopo, arquivos inesperados, symlinks, falhas de infra e limpeza. |

---

## 3. Classificação Obrigatória dos Scripts

Todo script deve declarar **categoria funcional** e **escopo de execução** em [script-governance.contract.json](../contracts/script-governance.contract.json):

- **Categorias funcionais:** `Validation`, `Testing`, `Security`, `Architecture`, `Governance`, `Provisioning`, `Operational`, `Diagnostic`, `Distribution`, `Homologation`.
- **Escopos de execução:** `PORTABLE`, `LOCAL_ONLY`, `CI_ONLY`, `LAB_ONLY`, `ENVIRONMENT_SPECIFIC`.
- **Alinhamento estrutural:** preserva os tipos estruturais de `validation.policy.json` (`entrypoint`, `wrapper`, `hook`, `build`, `verifier`, `utility`) como dimensão complementar.

---

## 4. Regras Gerais de Desenvolvimento e GitHub Actions

### 4.1 Desenvolvimento de Scripts
- Responsabilidade única e explícita; entradas validadas; saídas previsíveis; códigos de saída coerentes (`0` sucesso, `1` falha/violação, `2` bloqueio/uso inválido).
- Princípio do menor privilégio, isolamento de efeitos colaterais, idempotência (ou justificativa), timeouts em operações externas e limpeza de temporários (`finally`).
- Zero credenciais hardcoded, zero caminhos particulares hardcoded, prevenção de injeção de comandos (`spawnSync(cmd, argsArray)` sem interpolação de shell).
- Scripts de validação operam em modo **somente leitura** sobre os artefatos avaliados e **nunca corrigem silenciosamente** o problema que deveriam detectar.

### 4.2 GitHub Actions
- Workflows atuam como adaptadores e orquestradores de scripts portáveis existentes; não concentrar regras arquiteturais ou políticas de segurança exclusivamente em YAML.
- Permissões mínimas (`permissions: contents: read` por padrão), Actions externas fixadas por SHA completo imutável, runners hospedados pelo GitHub para PRs externos, validação de entradas de eventos externos sem interpolação direta em shell.
- Separar workflows de validação e publicação; configurar timeouts proporcionais; não converter falhas ou resultados ignorados em sucesso.

---

## 5. Contratos de Identificação e Resultados

- **Identificação centralizada:** os 19 metadados obrigatórios (identificador, nome, responsabilidade, categoria, escopo, ambientes, entradas, saídas, pré-requisitos, permissões, efeitos colaterais, timeout, códigos de saída, contratos, princípios, testes, Quality Gates, limitações e documentação) são mantidos centralmente em [script-governance.contract.json](../contracts/script-governance.contract.json), em conjunto com `@fileoverview`/cabeçalho e `validation.policy.json`.
- **Equivalência de estados:**
  - `PASSED` ↔ `PASS`
  - `FAILED` ↔ `FAIL`
  - `ERROR` ↔ `BLOCKED`
  - `SKIPPED` ↔ `NOT_RUN`
  - `NOT_APPLICABLE` ↔ `NOT_APPLICABLE`
  - `UNSUPPORTED` ↔ `NOT_RUN` ou `BLOCKED` (conforme obrigatoriedade do perfil)
- **Evidência obrigatória:** registrar alvo verificado, script executor, contrato/princípio avaliado, ambiente, resultado, evidências, nível de cobertura/realismo e limitações conhecidas. Em Quality Gates obrigatórios, qualquer estado diferente de aprovação bloqueia o gate salvo exceção documentada ou `NOT_APPLICABLE`.

---

## 6. Fluxo Obrigatório de Desenvolvimento (12 Etapas)

1. Investigação da necessidade → 2. Especificação arquitetural → 3. Identificação dos contratos aplicáveis → 4. Planejamento dos testes → 5. Implementação → 6. Validação de portabilidade → 7. Testes automatizados → 8. Revisão de segurança → 9. Homologação proporcional → 10. Verificação da governança → 11. Registro de evidências → 12. Integração ao Quality Gate correspondente.

A aplicação é proporcional ao risco: alterações triviais não exigem todos os agents, mas componentes críticos mantêm separação independente entre implementação (`script-engineer`), revisão (`security-reviewer`, `governance-inspector`) e homologação (`operational-homologator`, `homologation-reviewer`).

---

## 7. Planejamento das Futuras Validações e Mudanças Arquiteturais

Os 14 mecanismos planejados (`PV-01`..`PV-14` em [script-governance.contract.json](../contracts/script-governance.contract.json)) serão integrados na infraestrutura existente sem criar motores paralelos:

1. **Ampliação de `tools/validation/scripts/script-validator.mjs` (`QG-SCRIPT`):** incluir `sandbox/scripts/` e `integrations/docker-desktop-extension/host-bridge.mjs` em `collectScripts`, além de validar aderência ao inventário de `script-governance.contract.json` (`W4-D3`).
2. **Auditoria de workflows (`PV-06` / `PV-07`):** estender `tools/validation/` + `checkSecurity` com validador dedicado para `.github/workflows/*.yml` (permissões, SHA pinning, interpolação de eventos e timeouts).
3. **Integridade de evidências e realismo (`PV-12` / `PV-13`):** validar campos obrigatórios de evidência e distinguir simulações de validações reais em `tools/validation/contracts/policy.mjs`.
4. **Desacoplamento `bin/dev-base.mjs` (Onda 2):** mover a lógica de `scripts/starter-kit/init.mjs` para `tools/starter-kit/` eliminando a violação pendente da invariante `entrypointsMustNotImportFrom`.
