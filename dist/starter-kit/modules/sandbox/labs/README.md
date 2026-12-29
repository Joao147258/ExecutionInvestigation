# Módulo `sandbox/labs` (Starter Kit)

Este diretório fornece um template neutro (`example.lab.json`), um contrato declarativo de bootstrap de runtime (`runtime.example.json`) e os schemas de contrato (`templates/labs/schemas/lab-template.schema.json` e `templates/labs/schemas/lab-runtime.schema.json`) para projetos consumidores que habilitarem o módulo `sandbox`.

- Preencha os placeholders (`${REPO_SOURCE}`) apenas em tempo de execução via `--param REPO_SOURCE=...` ou configuração privada local fora do Git.
- **Bootstrap declarativo de runtime (`runtime.example.json`):** configure ferramentas/versões específicas do projeto consumidor seguindo `templates/labs/schemas/lab-runtime.schema.json` (`autoDetect`, `proxySafe`, `tools[]`) sem acoplar dependências externas ao núcleo.
- **Inspeção unilateral Host -> SBX (`sandbox/scripts/sbx-inspect.sh`):** realiza inspeção somente leitura do estado Git em `/workspace/repos/*` e runtimes disponíveis dentro da sandbox sem modificar host ou VM.
- **Isolamento do repositório do host:** `isolationPolicy.allowHostRepoMount: false` (padrão) impede mounts de repositórios do host dentro da VM; fontes locais são transferidas via `git bundle` temporário e removidas após o clone.
- **Sanitização de `origin`:** informe `repositories[].remoteUrl` (ex.: URL SSH/HTTPS do repositório remoto) com `sanitizeOriginRemote: true` para substituir ou remover qualquer referência ao caminho local.
- **Bootstrap e SSH dedicado:** o bootstrap configura `$HOME/.local/bin:/workspace/.sandbox-bin` em `.profile` e `.bashrc`; para operações Git remotas, gere uma chave SSH dedicada dentro da sandbox (Deploy Key) em vez de montar `~/.ssh` do host.
- **VS Code Remote-SSH em loopback:** o script `sandbox/scripts/sbx-remote-ssh.sh` automatiza `openssh-server` endurecido (somente chave dedicada, sem senha), publicação `127.0.0.1:<porta>:<porta>/tcp4` via `sbx port publish`, registro em `~/.ssh/config` (`Host sbx-<sandbox>`) e abertura no VS Code (`vscode-remote://ssh-remote+...`).
- Não requer Docker Desktop nem configurações globais do host.
