# Execution History (`tools/execution-history/`)

Motor determinístico em Node.js ESM puro (`>=24.0.0`, zero dependências externas) responsável por coletar, normalizar, sanitizar, renderizar em Markdown v2.1 e verificar históricos de execução sem dependência de LLM.

## 1. Estrutura modular

```text
tools/execution-history/
├── README.md
├── index.mjs                   # Interface pública FMA da feature (consumo externo via index.mjs)
├── config.mjs                  # Resolução dinâmica em 4 níveis e validação de fronteiras/timezone
├── pipeline.mjs                # Orquestração completa e --dry-run sem efeitos colaterais
├── recovery.mjs                # Descoberta de pendências e recuperação retroativa
├── reorganize.mjs              # Migração segura de projects/<hash>/ para sessions/YYYY/MM/DD/
├── contracts/
│   └── types.mjs               # Validação de payload, identidade federada e estados multidimensionais
├── adapters/
│   └── antigravity/
│       ├── index.mjs           # Fachada do adaptador
│       ├── discovery.mjs       # Descoberta direcionada via history.jsonl + brain/
│       ├── reader.mjs          # Leitura integral, reconstrução de chunks em Buffer e steps/output.txt
│       └── parser.mjs          # Parser JSONL resiliente e waitForTurnFlush
├── hierarchy/
│   ├── resolver.mjs            # Resolução ascendente de raiz e BFS de subagentes
│   └── task-graph.mjs          # Grafo de tarefas assíncronas, ciclos e pais conflitantes
├── processing/
│   ├── temporal.mjs            # Formatação IANA (America/Sao_Paulo) com offset real
│   ├── normalizer.mjs          # Normalização canônica com fila FIFO de correlação e ANSI
│   ├── sanitizer.mjs           # Redação obrigatória de segredos (sem falso positivo em [REDACTED:...])
│   └── consolidator.mjs        # Consolidação cronológica e lastDirectHumanActivityAt
├── presentation/
│   ├── naming.mjs              # Resolução determinística de títulos, envelopes humanos e slugs v2.0
│   ├── markdown-safety.mjs     # Sanitização Markdown embutida com mapa reversível de headings
│   ├── content-store.mjs       # Identidade SHA-256, equivalência exata e armazenamento único (C001..)
│   └── model.mjs               # Read Model v2.1: turnos, correlação visual, inventários e Content Store
├── storage/
│   ├── atomic.mjs              # canonicalStringify, sha256Hex, atomicWriteFile (tmp+fsync+rename)
│   ├── locks.mjs               # Lock exclusivo com verificação de PID vivo e token
│   ├── muted-sessions.mjs      # Controle de cortes (/corte, --mute/--unmute), faixas de exclusão e Session Seal Guard
│   ├── structure.mjs           # Layout canônico sessions/YYYY/MM/DD/ e cuts/YYYY/MM/DD/
│   ├── index-doc.mjs           # Geração e verificação determinística de index.md a partir do registry
│   ├── registry.mjs            # Registry v2 em stateDir, guarda de regressão, renomeação controlada e latest.md
│   ├── verifier.mjs            # Verificação multidimensional (física, estrutural, round-trip, espelho, latest, index e cobertura)
│   └── reconciler.mjs          # Auditoria e reconciliação não destrutiva central/espelho/registry/latest/index
├── migration.mjs               # Planejamento dry-run (com projeção v2.1) e migração controlada com rollback
└── export/
    ├── reconstructor.mjs       # Reconstrução determinística e verificação round-trip do Markdown v2.1
    └── markdown.mjs            # Renderizador v2.1 navegável, autossuficiente e verificador estrutural (v1/v2/v2.1)
```

## 2. Destinos e organização canônica

- **Central privada:** `~/Documentos/ExecutionHistory/<directoryKey>/` (`EH_CENTRAL_DIR`)
  - `index.md` (índice navegável determinístico gerado a partir do `registry.json`)
  - `latest.md` (conteúdo integral da conversa raiz com interação humana direta mais recente)
  - `sessions/YYYY/MM/DD/{data}_{horario}_{projeto}_{titulo}_{id}.md` (um arquivo por conversa raiz)
  - `cuts/YYYY/MM/DD/{data}_{horario}_{projeto}_{titulo}_{id}_corte-NN.md` (snapshots imutáveis de cortes diários)
- **Espelho local opcional:** `records/execution-history/` (`EH_MIRROR_DIR`, ignorado no `.gitignore`)
- **Estado operacional:** `~/.local/share/execution-history/<projectIdentifier>/` (`EH_STATE_DIR`) — `registry.json`, `locks/`, `snapshots/`, `pending-queue.json`, `diagnostics.jsonl`, `legacy-archive/`.
- **Fontes do provedor:** `~/.gemini/antigravity-cli/` (`EH_PROVIDER_SOURCE_ROOT`, estritamente somente leitura).

## 3. Comandos disponíveis (`node ...`)

- `node scripts/history/cli.mjs --doctor --workspace .` — diagnostica configuração, hook, registry, pendências e erros.
- `node scripts/history/cli.mjs --list --workspace .` — lista conversas do projeto e seus status (`EXPORTED`, `UNEXPORTED`, `OUTDATED`, `PARTIAL`, `MISSING_SOURCE`).
- `node scripts/history/cli.mjs --inspect <conversationId> --workspace .` — inspeciona uma conversa específica.
- `node scripts/history/cli.mjs --status --workspace .` — resume cobertura, `latest.md` e pendências.
- `node scripts/history/cli.mjs --export <conversationId|payload.json> [--dry-run] --workspace .` — exporta ou simula sem gravar.
- `node scripts/history/cli.mjs --verify --workspace .` — verifica integridade física, estrutural, espelho, `latest.md` e cobertura.
- `node scripts/history/cli.mjs --reconcile [--apply] --workspace .` — audita ou reconcilia central, espelho, registry e `latest.md`.
- `node scripts/history/cli.mjs --recover [--id <id>] [--apply] --workspace .` — planeja ou recupera conversas ausentes/desatualizadas.
- `node scripts/history/cli.mjs --reorganize [--apply] --workspace .` — migra artefatos legados `projects/<hash>/` com arquivamento seguro.
- `node scripts/history/cli.mjs --migrate-plan --workspace .` — gera plano determinístico em dry-run para migração v1.0 → v2.0.
- `node scripts/history/cli.mjs --mute <id> [--reason "<texto>"] [--last-turns <N>] [--since <ISO>] [--until <ISO>] [--full] [--seal] [--scope ambiente] --workspace .` — salva snapshot da seção em `cuts/YYYY/MM/DD/` (padrão `delta` desde o corte/retomada anterior) e congela a sessão.
- `node scripts/history/cli.mjs --unmute <id> [--force-sealed] [--scope ambiente] --workspace .` — retoma o registro (bloqueado automaticamente se a sessão foi selada por uma sessão nova).
- `node scripts/history/cli.mjs --list-muted [--scope ambiente] --workspace .` — lista sessões cortadas e seladas.
- Comandos inline na conversa (via `PreInvocation`, 0 tokens): `/corte [--final] [motivo]` e `/retomar`.
- `node bin/eh-inspect.mjs --list-workspaces` — investigação multi-diretório somente leitura nos alvos.
- `node --test tests/*/*.test.mjs` — executa toda a suíte de testes (`core`, `config`, `inspector`, `integration`, `distribution`).
- `node scripts/verify-all.mjs --target .` — executa todas as verificações estruturais, portabilidade e suítes de testes.
