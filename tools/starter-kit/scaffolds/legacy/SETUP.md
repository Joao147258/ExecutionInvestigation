# Execution History Starter Kit — `SETUP.md`

**Versão do núcleo distribuído (`installedCoreVersion`):** `0.3.0-native`

---

## 1. Finalidade

Este Starter Kit instala, configura, verifica, atualiza e remove a captura determinística de histórico de execução do projeto consumidor, sem acoplar governança externa nem exigir dependências npm ou `package.json`.

## 2. Pré-requisitos

- **Node.js `>= 24.0.0`** (módulos `.mjs` nativos; zero dependências externas).
- **Antigravity CLI** (ou provedor compatível) com suporte a lifecycle hook `Stop`.
- Permissões de leitura/escrita no workspace do projeto e na área privada de armazenamento (`~/Documentos/ExecutionHistory/` e `~/.local/share/execution-history/` por padrão).

## 3. Inventário do Starter Kit

- `tools/execution-history/` — motor determinístico de coleta, normalização, sanitização, persistência atômica e verificação.
- `scripts/history/cli.mjs` — CLI administrativa no escopo estrito do projeto (`--doctor`, `--list`, `--inspect`, `--status`, `--export`, `--verify`, `--reconcile`, `--recover`).
- `scripts/history/on-stop.mjs` — handler fino do hook `Stop`.
- `scripts/history/init.mjs` — instalador/atualizador/removedor controlado (`--plan`, `--apply`, `--remove`).
- `scripts/verify-config.mjs` e `scripts/verify-integration.mjs` — verificadores somente leitura da configuração e integração.
- `execution-history.config.example.json` e `.agents/hooks.example.json` — modelos de referência.
- `distribution-manifest.json` — inventário explícito com hashes SHA-256 desta distribuição.

## 4. Investigação Inicial

Antes de instalar ou alterar qualquer arquivo no projeto consumidor:
1. Confirme a raiz real do workspace e se o repositório usa Git.
2. Verifique se já existem `.agents/hooks.json`, `.gitignore`, `package.json` ou `execution-history.config.json`.
3. Execute o planejador em modo somente leitura (`node scripts/history/init.mjs --plan --target .`) para identificar colisões antes de escrever.

## 5. Configuração e Precedência

A resolução segue ordem determinística (maior para menor):
1. **Flags de CLI**: `--workspace`, `--project-name`, `--project-id`, `--directory-key`, `--central-dir`, `--mirror-dir`, `--no-mirror`, `--state-dir`.
2. **Variáveis de ambiente**: `EH_WORKSPACE_ROOT`, `EH_PROJECT_NAME`, `EH_PROJECT_ID`, `EH_DIRECTORY_KEY`, `EH_CENTRAL_DIR`, `EH_MIRROR_DIR`, `EH_NO_MIRROR`, `EH_STATE_DIR`, `EH_PROVIDER_SOURCE_ROOT`, `EH_TIMEZONE`.
3. **Manifesto local** (`execution-history.config.json` na raiz do projeto).
4. **Derivação determinística**: slug do nome do diretório + hash curto de `canonicalProjectId(realpathSync(workspaceRoot))`.

Quando `capabilities.localMirror` for `false` (ou `--no-mirror` / `EH_NO_MIRROR=true`), `mirrorDir` é resolvido como `null` e nenhum arquivo é gravado em `records/execution-history/`.

## 6. Planejamento (`--plan`)

Sempre execute primeiro em modo somente leitura:

```bash
node scripts/history/init.mjs --plan --target .
```

Se desejar operar sem espelho local no repositório:

```bash
node scripts/history/init.mjs --plan --target . --no-mirror
```

## 7. Instalação (Automática e Manual)

### Automática (recomendada)
```bash
node scripts/history/init.mjs --apply --target .
```
O instalador valida `.agents/hooks.json` antes de qualquer escrita, preserva hooks e scripts existentes, adiciona `records/execution-history/` ao `.gitignore` (quando o espelho está ativo), atualiza `package.json` **apenas se ele já existir**, e executa rollback atômico em caso de falha parcial.

### Manual
1. Copie `execution-history.config.example.json` para `execution-history.config.json` e ajuste `projectName`, `projectIdentifier` e `directoryKey` (ou use `init.mjs --plan` para obter os valores derivados).
2. Mescle a chave `execution-history-bootstrap` de `.agents/hooks.example.json` em `.agents/hooks.json`.
3. Se `capabilities.localMirror` for `true`, adicione `records/execution-history/` ao `.gitignore`.

## 8. Adaptação

- Para alterar o fuso horário ou desativar o espelho localmente, edite `timezone` ou `capabilities.localMirror` em `execution-history.config.json`.
- Nunca grave caminhos pessoais absolutos (`/home/...`, `/Users/...`, `C:\Users\...`) ou segredos em `execution-history.config.json`.

## 9. Verificação

Execute os verificadores somente leitura após a instalação:

```bash
node scripts/history/cli.mjs --doctor --workspace .
node scripts/verify-config.mjs --target .
node scripts/verify-integration.mjs --target .
node scripts/history/cli.mjs --verify --workspace .
```

## 10. Atualização Preservando Adaptações Locais

1. Compare `installedCoreVersion` em `execution-history.config.json` com a versão do novo Starter Kit (`0.3.0-native`).
2. Substitua apenas os diretórios/scripts do motor (`tools/execution-history/`, `scripts/history/*.mjs`, `scripts/verify-*.mjs`) — **não sobrescreva** `execution-history.config.json` nem `.agents/hooks.json` manualmente.
3. Execute `node scripts/history/init.mjs --apply --target .`: o instalador preserva `projectName`, `projectIdentifier`, `directoryKey`, `timezone` e `capabilities` locais, atualizando apenas `installedCoreVersion` no manifesto e mantendo hooks de terceiros intactos.
4. Revalide com `--doctor` e `verify-integration.mjs`.

## 11. Recuperação e Reconciliação

- Para auditar ou sincronizar central, espelho (se ativo), registry, `index.md` e `latest.md`:
  - `node scripts/history/cli.mjs --reconcile --workspace .` (adicione `--apply` para corrigir divergências).
- Para descobrir e recuperar sessões ausentes ou desatualizadas do projeto:
  - `node scripts/history/cli.mjs --recover --workspace .` (adicione `--apply` para exportar).

## 12. Remoção Preservando Históricos

```bash
node scripts/history/init.mjs --remove --target .
```
Remove apenas `execution-history.config.json`, a entrada `execution-history-bootstrap` de `.agents/hooks.json` e os scripts `history:*` adicionados em `package.json`. **Nunca exclui** históricos já gravados na central privada nem configurações de terceiros.

---

## Protocolo de 7 Passos para Agentes

1. Ler as instruções e políticas locais do projeto-alvo.
2. Investigar arquivos existentes (`.agents/hooks.json`, `.gitignore`, `package.json`, `execution-history.config.json`).
3. Identificar conflitos, pré-requisitos e capacidades desejadas.
4. Preparar e apresentar o plano (`init.mjs --plan --target .`).
5. Aplicar apenas as alterações autorizadas (`init.mjs --apply --target .`).
6. Executar verificações (`--doctor`, `verify-config.mjs`, `verify-integration.mjs`).
7. Relatar arquivos alterados, evidências observadas e eventuais pendências.

## 8 Limites Obrigatórios

1. Preservar hooks, scripts e políticas já existentes no projeto consumidor.
2. Não copiar governança interna da Core Harness (`.agents/execution-history/`, `specs/`, `plans/`).
3. Nunca gravar credenciais, segredos ou caminhos pessoais em manifestos ou código distribuído.
4. Confirmar o diretório de trabalho (CWD) efetivo do hook `Stop` na superfície usada.
5. Não criar `package.json` em projetos que não o utilizam.
6. Lembrar que `.gitignore` não protege arquivos já rastreados no Git (`git ls-files`).
7. Presença de arquivos não comprova funcionamento — sempre validar com `--doctor` e `verify-integration.mjs`.
8. Nunca excluir históricos na central privada durante atualização ou remoção.
