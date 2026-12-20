# Política de Segurança (`SECURITY.md`)

## 1. Escopo e Modelo de Ameaças

O `ExecutionInvestigation` manipula diretórios locais, históricos de execução, configurações de ambiente Linux e templates de containers/sandboxes. As principais garantias implementadas são:

- **Modo somente leitura em investigação**: `bin/eh-inspect.mjs`, `bin/dev-base.mjs machine`, `projects` e `investigate collect` nunca gravam arquivos nos workspaces investigados.
- **Confinamento de caminhos e symlinks**: `assertConfinedPath` bloqueia traversal (`..`) e escapes via links simbólicos em operações de escrita, backup e rollback.
- **Escrita atômica**: persistência crítica utiliza arquivo temporário irmão + `renameSync` (com `fsyncSync` opcional via `durable: true`).
- **Execução segura de subprocessos**: uso de `spawnSync(cmd, argsArray)` sem interpolação de shell.
- **Sanitização e redação**: tokens, credenciais e URLs com senha são redigidos antes de exportação ou geração de relatórios.

## 2. Versões Suportadas

| Versão | Suporte |
| :--- | :--- |
| `0.4.x` (`main`) | Ativo |
| `< 0.4.0` | Descontinuado |

## 3. Como Reportar Vulnerabilidades

- **Não** abra uma issue pública para vulnerabilidades exploráveis, vazamento de credenciais ou bypass de confinamento.
- Utilize o canal privado **GitHub Security Advisories** do repositório (ou contato privado direto com o mantenedor) informando:
  - Descrição do vetor e impacto.
  - Passos mínimos de reprodução em ambiente isolado.
  - Versão do Node.js e sistema operacional.
- Caso um segredo seja detectado em histórico Git já publicado, ele deve ser tratado como comprometido: realize **rotação e revogação imediata** junto ao provedor antes de qualquer limpeza de histórico.
