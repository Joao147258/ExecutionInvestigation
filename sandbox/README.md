# Docker Sandboxes (`sbx`) — `ExecutionInvestigation`

> **Compatibilidade:** validado com `sbx v0.57.0` (suporte mínimo `sbx >= 0.50.0` para `sbxenv.yaml` `schemaVersion: "1"`). A interface `sbx env` é experimental na CLI da Docker.

---

## 1. Modalidades de Execução

| Modalidade | Pré-requisitos no Host | Quando Utilizar |
| :--- | :--- | :--- |
| **Native** | Node.js `>=24.0.0`, Git | Execução padrão direta no sistema operacional sem virtualização. |
| **SBX Essential** | `sbx` (`>=0.50.0`), `/dev/kvm` (Linux) | Execução isolada com Node.js `>=24`, Git, Bash, testes e quality gates essenciais, sem exigir Node.js no host nem conta de provedor de IA (`agent: shell`). |
| **SBX Full** | `sbx` (`>=0.50.0`), `/dev/kvm` (Linux) | Investigação e homologação ampliada com Docker/Compose interno, ShellCheck, TypeScript e Gitleaks quando disponíveis na sandbox. |

---

## 2. Instalação em Novos Dispositivos

### Windows (Exige WSL2)
A execução nativa em PowerShell/`cmd` não é suportada. No Windows:
1. Utilize o script idempotente em duas fases [sandbox/scripts/setup-wsl2.ps1](scripts/setup-wsl2.ps1) (simule antes com `-Plan` omitindo `-Apply`):
   ```powershell
   # Fase 1 (PowerShell como Administrador, caso WSL2 não esteja instalado):
   .\sandbox\scripts\setup-wsl2.ps1 -RepoUrl <url-do-repositorio> -Apply
   # Reinicie o Windows, finalize o primeiro login do Ubuntu e rode o mesmo comando novamente (Fase 2).
   ```
   *(Nota: a execução real de `setup-wsl2.ps1` requer um host Windows físico e não é executada em Linux.)*
2. Alternativamente, instale manualmente com `wsl --install -d Ubuntu`, abra o terminal Linux do **WSL2**, clone o repositório dentro do filesystem Linux (`~/ExecutionInvestigation`, evitando `/mnt/c/` para preservar desempenho e permissões POSIX `0600`/`0700`) e siga os passos Linux abaixo.

### Linux (Ubuntu / Debian ou WSL2)
1. Garanta Docker Engine instalado e acesso ao `/dev/kvm` (`sudo usermod -aG kvm "$USER"`).
2. Instale `sbx` via pacote oficial ou release `DockerSandboxes-linux-amd64.tar.gz` em `~/.local/bin/sbx`.
3. Clone o repositório e execute o diagnóstico sem depender de Node.js no host:
   ```bash
   ./sandbox/scripts/sbx-bootstrap.sh diagnose
   ./sandbox/scripts/sbx-bootstrap.sh plan essential
   ```
   Caso o dispositivo não suporte virtualização/KVM, utilize o **modo Native** diretamente (`node scripts/verify-all.mjs --target . --profile full`).

---

## 3. Fluxos de Uso

```bash
# Diagnóstico, perfis e planejamento via CLI do projeto (Native)
node bin/dev-base.mjs sandbox diagnose --json
node bin/dev-base.mjs sandbox profiles --target . --json
node bin/dev-base.mjs sandbox plan --target . --profile essential --json
node bin/dev-base.mjs sandbox verify --target . --json

# Homologação isolada em cópia (--clone) sem modificar o repositório original
./sandbox/scripts/sbx-bootstrap.sh homologate full

# Dentro da sandbox:
./sandbox/scripts/provision-essential.sh
node scripts/verify-all.mjs --target . --profile full
node --test tests/*/*.test.mjs
```

---

## 4. Segurança e Isolamento

- `agent: shell` dispensa credenciais de provedores de IA para ferramentas determinísticas.
- `sandboxOptions.writableEnvFiles: false` e `sandboxOptions.skills: readonly` impedem que processos na sandbox alterem configurações de host.
- Nunca monte `$HOME`, `~/.ssh`, `~/.gemini` ou o socket Docker do host em `sbxenv.yaml`.
