# Guia de Docker e Sandboxes (`sbx`)

## Diferenciação Fundamental

- **Container Docker convencional (`compose.yaml`, `Dockerfile`):** isola processos, sistema de arquivos e rede de uma aplicação/serviço, mas **não** equivale a uma sandbox de segurança dedicada para agentes de IA.
- **Docker Sandboxes (`sbxenv.yaml`):** manifesto específico para isolar execução de agentes (`skills: readonly`, `writableEnvFiles: false`, workspace delimitado).

## Boas Práticas Aplicadas nos Templates

- **Multi-stage builds (`Dockerfile.example`):** estágios separados `deps`, `test` e `runtime` com imagem Node 24 Alpine pinada e execução com `USER node` (não-root).
- **`.dockerignore`:** exclui `.git/`, `node_modules/`, `.env*`, `records/`, `sandbox/`, `dist/` e `coverage/`.
- **Compose (`compose.yaml`):** rede bridge isolada, volume nomeado, `read_only: true`, `no-new-privileges:true`, limites de CPU/memória e `healthcheck`.
- **Proibições:** nunca montar `/var/run/docker.sock`, `$HOME` completo ou credenciais do host.

## Validação e Modalidades (`Native`, `SBX Essential`, `SBX Full`)

Consulte [tools/sandbox/README.md](../../tools/sandbox/README.md) para detalhes completos dos perfis `essential` e `full`, instalação do `sbx` em outros dispositivos e scripts em `tools/sandbox/provisioning/`.

```bash
docker compose -f templates/starter-kit/modules/containers/compose.yaml config --quiet
node scripts/verify-containers.mjs --target .
node bin/dev-base.mjs sandbox diagnose --json
node bin/dev-base.mjs sandbox verify --target . --json
node scripts/verify-all.mjs --target . --profile sandbox
```

Quando `docker` ou `sbx` não estiverem disponíveis no ambiente, a validação correspondente deve ser registrada como `BLOCKED` ou `NOT_RUN`, nunca como `PASS`. O modo **Native** permanece totalmente funcional sem `sbx` ou Docker.

> **Importante sobre `sbx env plan --clone`:** Na CLI oficial do Docker Sandboxes, `sbx env plan` é um recurso experimental de planejamento (pré-visualização). O subcomando `plan-homologation` (e o alias `homologate`) do `tools/sandbox/provisioning/sbx-bootstrap.sh` executa apenas esse planejamento em cópia — a homologação real em sandbox exige iniciar o ambiente (`run`) e executar os quality gates e testes dentro dele.
