# Guia de Homologação de Uso Real

Este guia define como comprovar que capacidades e scripts do `ExecutionInvestigation` funcionam pela perspectiva de um consumidor real (`REG-SCR-005` .. `REG-SCR-009`).

---

## 1. Provisionamento de Ambiente Limpo e Fixtures

- **Isolamento obrigatório (`REG-SCR-004`):** crie diretórios temporários em `os.tmpdir()` (como em `tests/integration/clean-clone.test.mjs` e `tests/integration/starter-kit-composable.test.mjs`).
- **Isolamento de `HOME`:** quando a funcionalidade consultar variáveis de usuário, defina um `HOME` temporário controlado em vez de acessar `~/.ambiente`, `~/.gemini` ou `~/.local/bin` reais.
- **Fixtures representativas:** mantenha fixtures sintéticas sem dados pessoais ou credenciais reais, cobrindo configurações válidas, ausentes e inválidas.
- **Limpeza garantida:** remova todos os recursos temporários em blocos `finally`, verificando se nenhum resíduo permanece no working tree.

---

## 2. Roteiro pela Perspectiva do Consumidor (`REG-SCR-005` .. `REG-SCR-007`)

Para artefatos distribuíveis (`dist/starter-kit/`) e CLIs públicas (`dev-base`, `eh-inspect`), simule em diretório separado da árvore de desenvolvimento:

1. Obtenção do artefato distribuído (`dist/starter-kit/`).
2. Instalação (`scripts/starter-kit/init.mjs --target <dir> --modules ... --apply`).
3. Provisionamento inicial e configuração.
4. Descoberta de capacidades (CLI `--help`, manifestos, skills instaladas).
5. Execução dos comandos públicos fora da raiz do repositório original.
6. Validação de resultados, códigos de saída e efeitos colaterais.
7. Simulação de falhas (argumentos inválidos, permissões, config ausente/corrompida).
8. Atualização (`--update`), rollback (`--rollback`) e remoção/limpeza (`--uninstall`).

---

## 3. Níveis de Realismo Proporcional (`REG-SCR-008`)

Nunca apresente um nível inferior como comprovação de um nível superior:

| Nível | O que comprova | O que NÃO comprova |
| :--- | :--- | :--- |
| **Teste unitário** | Comportamento isolado de função/classe | Integração CLI, filesystem real ou infra externa |
| **Teste de contrato** | Conformidade de schema, JSON, assinaturas e fronteiras FMA | Fluxo operacional completo do consumidor |
| **Integração simulada** | Interação entre módulos com mocks/stubs (ex.: `mock-adapter.mjs`, mock de `sbx`) | Isolamento real de microVM, Docker daemon ou host real |
| **Integração real** | Execução conjunta de módulos reais sobre filesystem/Git temporário | Experiência completa de instalação/atualização externa |
| **End-to-end (E2E)** | Fluxo completo via CLI pública em ambiente isolado | Operação em infraestrutura específica de produção/host |
| **Homologação operacional** | Uso real representativo em ambiente limpo ou laboratório autorizado | — |

---

## 4. Cenários Obrigatórios (`REG-SCR-009`) e Evidências

Antes de declarar homologação, avalie os cenários aplicáveis (caminhos com espaços/caracteres especiais, execução de outro `cwd`, config ausente/inválida, dependência ausente, interrupção, concorrência, reexecução idempotente, estado parcial, acesso fora do escopo, arquivos inesperados, symlinks e limpeza).

Registre sempre: alvo verificado, script/comando executado, contrato avaliado, ambiente utilizado, status final, evidências objetivas, nível de realismo alcançado e limitações conhecidas.
