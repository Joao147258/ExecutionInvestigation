# AGENTS.md — ExecutionInvestigation

**Escopo:** Base integrada de ferramentas determinísticas para investigação técnica, diagnóstico do ambiente Linux, gestão de projetos pessoais e Starter Kit composável (`Node.js >= 24.0.0`, ESM puro, zero dependências externas no runtime).

## 1. Fronteiras, Perfil FMA e Princípios

- **Independência de harness:** todas as ferramentas em `bin/` e `scripts/` operam diretamente no terminal sem LLM ou Antigravity CLI.
- **Perfil FMA (`fma.config.json`):**
  - `app`: `bin/` e `scripts/` (composition roots).
  - `platform`: `tools/platform/` (transversal; nunca importa de `tools/<feature>`, `scripts/` ou `bin/`).
  - `features`: `tools/execution-history/`, `tools/machine/`, `tools/projects/`, `tools/investigation/`, `tools/sandbox/`, `tools/launcher/` (consumo externo via `index.mjs`).
- **Zero caminhos pessoais ou segredos:** nunca gravar `/home/<user>/`, `/Users/<user>/`, `C:\Users\...`, tokens ou credenciais em código, manifestos ou templates distribuídos.
- **Preservar compatibilidade:** `bin/eh-inspect.mjs`, `bin/dev-base.mjs`, `scripts/history/*.mjs` e `execution-history.config.json` v1.0 mantêm contrato estável.
- **Registro obrigatório no Changelog:** toda alteração em `bin/`, `scripts/`, `tools/`, `templates/`, `package.json` ou `fma.config.json` deve ser registrada em `CHANGELOG.md` (sob `## [Não lançado]` ou seção de versão), validado mecanicamente por `QG-PUB` (`scripts/verify-publication.mjs`).
- **Separar observar, planejar e aplicar:**
  - Leitura (`doctor`, `list`, `verify`, `--plan`, `inventory`, `investigate collect`) nunca modifica os alvos investigados.
  - Mutações em projetos consumidores exigem `--plan` prévio e backup reversível.
  - Alterações fora deste repositório (ex.: `~/.local/bin`, `~/.gemini/`, `~/.zshrc`) são **Classe C** e exigem autorização humana explícita.

## 2. Classificação de Arquivos e Privacidade (`.local/` e `.git/info/exclude`)

- Antes de criar qualquer arquivo, determine seu escopo: **público/versionado** vs **local/privado**.
- Arquivos particulares (planejamentos internos, rascunhos, investigações, evidências, relatórios locais, configs pessoais) devem ser gravados diretamente em `.local/` (`planning/`, `drafts/`, `investigations/`, `evidence/`, `reports/`, `config/`, `tmp/`).
- **Proibido:**
  - Criar arquivos privados em diretórios públicos (`docs/`, `templates/`, `tools/`).
  - Usar `.gitignore` como inventário manual de arquivos pessoais; utilize `.local/` ou `node scripts/setup-local-exclude.mjs --target . --apply` (`.git/info/exclude`).
  - Usar `git add -f`, `assume-unchanged` ou `skip-worktree` para arquivos privados.
  - Desativar quality gates ou excluir arquivos locais do usuário sem autorização explícita.
- Valide mecanicamente com `node scripts/verify-versioning.mjs --target .`.

## 3. Verificações Obrigatórias

Antes de concluir alterações neste repositório:

```bash
node scripts/build-starter-kit.mjs
node scripts/verify-all.mjs --target . --profile full
node --test tests/*/*.test.mjs
```

## 4. Evidência Obrigatória

Relate apenas comandos efetivamente executados após a última edição, citando caminhos, exit codes e status (`PASS`, `FAIL`, `BLOCKED`, `NOT_RUN`, `NOT_APPLICABLE`).

## 5. Governança de Scripts

Fonte canônica: [Política de Governança de Scripts](docs/validation/script-governance-policy.md) e [Contrato de Governança de Scripts](docs/contracts/script-governance.contract.json).

Antes de criar, modificar ou executar um script:

1. Identifique sua responsabilidade e seu ambiente de execução.
2. Consulte os contratos, políticas e scripts existentes.
3. Verifique se a capacidade já existe.
4. Identifique entradas, dependências, permissões e efeitos colaterais.
5. Defina como seu comportamento será testado.
6. Utilize os mecanismos existentes de configuração e resolução de caminhos.
7. Preserve os limites arquiteturais.
8. Documente decisões e limitações relevantes.
9. Valide o comportamento em cenários positivos e negativos.
10. Registre evidências verificáveis antes de declarar conclusão.

- Nunca introduza uma dependência de caminhos particulares da máquina do desenvolvedor em componentes portáveis ou executados pelo GitHub Actions.
- Nunca assuma que arquivos ignorados pelo Git estarão presentes na CI.
- Nunca apresente testes simulados como comprovação de integração real.
- Nunca altere testes, validadores ou políticas exclusivamente para obter aprovação artificial.
- Nunca declare uma funcionalidade homologada sem evidências proporcionais à sua responsabilidade.
- Quando uma capacidade depender de infraestrutura externa, diferencie o que pode ser comprovado por testes locais, CI, simulação e homologação real.
- Na ausência de uma infraestrutura necessária, registre a limitação. Não invente resultados.

## 6. Contexto Automático de Sandbox e Execução de Ondas (`W*-D*`)

- **Contexto automático Host → SBX (somente leitura):** ao investigar ou validar trabalho em uma sandbox SBX:
  1. Consulte [docs/contracts/sandbox-runtime-facts.json](docs/contracts/sandbox-runtime-facts.json) antes de assumir caminhos ou ferramentas da imagem base.
  2. Use `node bin/dev-base.mjs lab inspect <lab> --json` quando disponível, ou colete em **uma única chamada** `sbx ls`, os repositórios ativos em `/workspace/repos/*` e os logs do agente em `$HOME/.gemini/antigravity-cli/{history.jsonl,brain}` (nunca confundir `workspace-anchor/` no host com o clone ativo `/workspace/repos/*`).
- **Disciplina de ondas:** implemente no máximo **1–2 entregas (`W*-D*`) por ciclo** com checkpoint entre elas.
- **Sincronia de bloco (`W*-B*`) entre Host, SBX e GitHub:**
  1. Inicie cada bloco com `git pull --ff-only` (apenas 1 ambiente editando a branch por vez).
  2. Feche o bloco atomicamente no mesmo commit com código/testes, `CHANGELOG.md`, `docs/contracts/status.current.json` e referência `Refs #N` / `Closes #N`, seguido de `git push`.
  3. Homologue no host após `git pull --ff-only` com `node scripts/verify-all.mjs --target . --profile full` (e `node bin/dev-base.mjs lab inspect <lab> --json` quando aplicável).
- **Contrato prévio para infra/runtime/CLI:** antes de implementar entregas que interajam com SBX, runtime ou CLI, consulte [docs/contracts/sandbox-runtime-facts.json](docs/contracts/sandbox-runtime-facts.json) e crie ou consulte `docs/contracts/implementations/IMP-*.json` ([implementation-contract.schema.json](docs/contracts/schemas/implementation-contract.schema.json)).
- **Proibido adivinhar caminhos ou binários:** nunca faça suposições sobre caminhos externos (ex.: `.gemini/antigravity-cli`) ou binários de sistema (`xz`, `apt-get`); verifique no ambiente real ou importe do módulo proprietário.

## 7. Smoke Test Real e Critério para `VERIFIED`

- Testes com backend mockado comprovam apenas `simulated_integration`, nunca homologação real.
- Antes de marcar entregas em `tools/labs/`, `tools/sandbox/`, `bin/` ou provisionamento como `verifiedStatus: "VERIFIED"` em [docs/contracts/status.current.json](docs/contracts/status.current.json):
  1. Execute smoke test real conforme [real-usage-homologation](.agents/skills/real-usage-homologation/SKILL.md) contra um container `docker.io/sbx/shell` limpo ou sandbox real ativa.
  2. Execute revisão independente somente leitura via `homologation-reviewer` ou `operational-homologator` sobre o `git diff`.
  3. Se a infraestrutura real não estiver disponível, mantenha `PARTIALLY_VERIFIED` ou `NOT_VERIFIED` com a limitação registrada explicitamente.
