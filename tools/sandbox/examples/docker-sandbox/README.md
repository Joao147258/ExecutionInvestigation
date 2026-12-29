# Laboratório Opcional — Docker Sandboxes (`sbx`)

> **Execução primária:** `node bin/eh-inspect.mjs` diretamente no host com Node.js `>=24.0.0`.  
> Docker e Docker Sandboxes são **estritamente opcionais** e não constituem dependência da ferramenta.

## 1. Pré-requisitos

- **Execução direta (sem Docker):** Node.js `>=24.0.0` (zero dependências externas).
- **Para usar Docker Sandboxes (`sbx`):**
  - Docker Engine instalado no host.
  - CLI `sbx` (`v0.45+` para kits v3 / `sbxenv.yaml`).
  - Diretórios locais `tools/sandbox/examples/docker-sandbox/output/` e `tools/sandbox/examples/docker-sandbox/sources/` (ignorados no `.gitignore`).

## 2. Avaliação sobre `Dockerfile`

**Decisão:** um `Dockerfile` próprio **não foi criado** nesta etapa porque:
- O investigador (`bin/eh-inspect.mjs`) e todo o motor (`tools/execution-history/`) são JavaScript ESM puro (`.mjs`) compatível com Node.js `>=24.0.0`, sem dependências npm externas nem compilação nativa.
- A imagem oficial `node:24-slim` já atende à execução direta em container sem empacotamento adicional.
- Um `Dockerfile` próprio só se justifica se um kit específico do `sbx` vier com Node `<24` ou se houver necessidade de empacotar ferramentas extras de sistema operacional.

## 3. Segurança e Delimitação do `sbxenv.yaml`

- O arquivo `tools/sandbox/examples/docker-sandbox/sbxenv.yaml` reside **fora** do workspace gravável (`./output`), impedindo que um agente em execução dentro da sandbox altere a própria configuração de montagem.
- `../..` (`/workspace/inspector`) e `./sources` (`/workspace/sources`) estão explicitamente montados com `readOnly: true`.
- Nenhuma credencial, caminho pessoal ou diretório real `~/.gemini` é montado por padrão. Caso credenciais sejam necessárias em um experimento futuro, devem ser injetadas apenas no host via `sbx secret set`.

## 4. Uso Seguro

1. Crie as pastas locais de laboratório (já ignoradas pelo Git):
   ```bash
   mkdir -p tools/sandbox/examples/docker-sandbox/output tools/sandbox/examples/docker-sandbox/sources
   ```
2. Planeje antes de iniciar a sandbox e declare explicitamente o modo de skills:
   ```bash
   sbx env plan -f tools/sandbox/examples/docker-sandbox/sbxenv.yaml
   ```
3. Dentro da sandbox, execute o investigador apontando a saída apenas para a área delimitada:
   ```bash
   node /workspace/inspector/bin/eh-inspect.mjs --workspace /workspace/sources/meu-projeto --export <conversationId> --output-dir /workspace/exports --provider-source-root /workspace/sources/provider
   ```

## 5. Preparado vs. Efetivamente Testado

- **Configuração preparada e validada estaticamente:** `sbxenv.yaml`, `.gitignore` e ausência de caminhos pessoais/credenciais verificados por `scripts/verify-portability.mjs` e `scripts/verify-containers.mjs`.
- **Ambiente `sbx` em runtime:** requer `sbx` instalado no host (`sbx v0.57.0+`) e permissão em `/dev/kvm`; quando ausente, a execução retorna `BLOCKED` de forma explícita e o modo nativo permanece integralmente funcional.
