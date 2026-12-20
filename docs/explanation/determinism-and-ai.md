# Determinismo e Inteligência Artificial

O `ExecutionInvestigation` parte de uma divisão clara entre o que **máquinas verificam objetivamente** e o que **agentes de IA interpretam e decidem**.

## 1. Fronteira de Responsabilidades

| Dimensão | Papel do Mecanismo Determinístico | Papel do Agente de IA |
| :--- | :--- | :--- |
| **Descoberta e coleta** | Lê estado Git (`-z`), inventário de runtimes, catálogo XDG e ponteiros de sessão; redige segredos antes de gravar fora do alvo. | Escolhe o `--topic`, relaciona sintomas e formula hipóteses testáveis. |
| **Arquitetura (FMA)** | Tokeniza imports/exports, detecta ciclos DFS, bloqueia `platform -> features`, `features -> app`, `app -> feature internal` e bypasses. | Decide limites de domínio, coesão semântica e quando dividir ou promover código. |
| **Qualidade e Segurança** | Executa `node --test`, `node --check`, `QG-SEC`, `QG-PORT`, `QG-VER`, `QG-DOCS` com estados `PASS`/`FAIL`/`BLOCKED`/`NOT_RUN`. | Projeta casos de teste significativos, avalia clareza documental e corrige causas-raiz. |
| **Distribuição** | Calcula SHA-256, bloqueia sobrescrita de arquivos `managed` editados localmente e executa backups/rollback. | Adapta arquivos `scaffold` (`AGENTS.md`, `fma.config.json`, `compose.yaml`) ao contexto do consumidor. |

## 2. O que um Verificador Estático NÃO Garante

- Um grafo de imports acíclico **não** comprova qualidade de modelagem de domínio, coesão semântica nem conformidade integral com SOLID.
- A ausência de segredos detectados por regex ou `gitleaks` **não** garante anonimização absoluta ou ausência de riscos lógicos.
- Instruções em arquivos `.agents/agents/*.md` ou `AGENTS.md` orientam o agente, mas **não** equivalem a controles impostos pelo sistema operacional ou pela sandbox.
