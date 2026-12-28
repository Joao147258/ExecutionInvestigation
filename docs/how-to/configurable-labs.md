# Como Usar Laboratórios Configuráveis (`dev-base lab`)

## 1. Arquitetura e Princípios
A infraestrutura de laboratórios configuráveis (`tools/labs/`, `tools/sandbox/`, `tools/labs/templates/`) permite planejar, provisionar, observar e validar ambientes isolados sobre **Docker Sandboxes (`sbx`)** mantendo separação estrita entre:
- **Template público** (`tools/labs/templates/<unit>/<unit>.lab.json`) — versionado, neutro e sem segredos.
- **Parâmetros privados** (flags CLI `--param`, variáveis `DEV_BASE_*` ou config privada opcional) — nunca persistidos em claro no manifesto do host.
- **Manifesto efetivo** — resolvido exclusivamente em memória.
- **Estado operacional mínimo** (`stateDir/<labId>.state.json`) — apenas metadados sanitizados.

## 2. Diagnóstico do SBX, Autenticação e Daemon
Antes de provisionar qualquer laboratório, valide o host com:
```bash
node bin/dev-base.mjs sandbox doctor --human
node bin/dev-base.mjs sandbox status --json
node bin/dev-base.mjs sandbox logs --tail 50 --json
```
- **Contexto de usuário (`root` vs convencional):** não execute `sbx` como `root` se ele foi instalado/autenticado no usuário convencional, e não reinstale o `sbx` como `root`.
- **Autenticação:** se `sandbox doctor` indicar `AUTH_REQUIRED`, execute manualmente `sbx login` no usuário da sessão (a autenticação do `docker` Engine/Desktop não substitui o `sbx login`).
- **Daemon não bloqueante:** use `sbx daemon start --detach` (ou `startDaemonDetached`), nunca `sbx daemon start` encadeado em `&&` sem `--detach`.

## 3. Precedência de Configuração
1. Flags explícitas da CLI (`--context-dir`, `--config-dir`, `--state-dir`, `--sbx-bin`, etc.)
2. Variáveis de ambiente (`DEV_BASE_LAB_*`, `SBX_BIN`)
3. Arquivo privado opcional (`$XDG_CONFIG_HOME/dev-base/labs.private.json`)
4. Padrões determinísticos XDG/FMA (`resolveXdgDirs()`)

## 4. Diferença entre Containers Convencionais e Sandboxes (`sbx`)
- **Containers Docker convencionais** rodam no Docker Engine (`default` ou `desktop-linux`) e aparecem na aba *Containers* do Docker Desktop.
- **Sandboxes SBX** rodam em microVMs gerenciadas pelo daemon `sandboxd` (`/dev/kvm`), com isolamento próprio, **sem** montar `$HOME` nem `/var/run/docker.sock` do host. Trocar o contexto Docker não exibe sandboxes na aba Containers.

## 5. Criação de Novos Templates e Homologação Futura
1. Crie um arquivo `<nome>.lab.json` em `tools/labs/templates/<nome>/` seguindo [lab-template.schema.json](../../tools/labs/contracts/lab-template.schema.json).
2. Valide em modo planejamento (sem criar sandbox):
   ```bash
   node bin/dev-base.mjs lab plan --template <nome> --name <lab-id> --param KEY=VALUE
   ```
3. Quando autorizado a homologar em ambiente real:
   - `node bin/dev-base.mjs lab create --template <nome> --name <lab-id> --confirm`
   - `node bin/dev-base.mjs lab verify --name <lab-id> --template <nome>`
   - `node bin/dev-base.mjs lab open --name <lab-id> --project <subdir>` (preview; `--apply` para abrir)
   - `node bin/dev-base.mjs lab rm --name <lab-id> --confirm`

## 6. Integração Opcional com Docker Desktop e Starter Kit
- **Docker Desktop:** o módulo opcional em `integrations/docker-desktop-extension/` consome apenas a CLI `dev-base` via `host-bridge.mjs` (allowlist + confirmação obrigatória para `create`/`rm`). O núcleo funciona 100% sem Docker Desktop.
- **Starter Kit:** inclui apenas o schema e um scaffold neutro (`templates/starter-kit/modules/sandbox/labs/`), sem configurações privadas nem a extensão gráfica.

## 7. Separação de Camadas e Fluxo de Ambientes
O `ExecutionInvestigation` separa explicitamente cinco camadas para evitar acoplamento entre configuração pessoal, código público e runtime isolado:

| Camada | Localização | Responsabilidade |
|---|---|---|
| **Gerenciamento do Host (CLI)** | `~/.ambiente/` | Configurações pessoais do launcher e receitas privadas de laboratórios (`~/.ambiente/laboratories/<labId>/`). |
| **Privado do Repositório** | `<repo>/.local/` | Planejamentos, rascunhos, relatórios, evidências e contratos locais do projeto (protegidos por `.gitignore` e `.git/info/exclude`). |
| **Runtime de Laboratórios** | `~/Dev_Labs/<labId>/` | Estado externo ao repositório (`workspace-anchor` gravável e artefatos `LCP`/`LRP` exportados). |
| **Sistema XDG** | `~/.local/{bin,state}/`, `~/.config/` | Launchers/binários do usuário, estado do daemon `sandboxd`, metadados de provisionamento e ponteiro da ponte (`repo-root`). |
| **Sandbox Isolada (SBX)** | `/workspace/` (microVM) | Clone gravável em `/workspace/repos/primary-core`, contexto em `/workspace/.lab-context/` e comandos em `/workspace/.sandbox-bin/`, mantendo o repositório do host montado em `:ro`. |
