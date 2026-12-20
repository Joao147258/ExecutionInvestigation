# Inversão de Dependência nas Integrações

O princípio da **Inversão de Dependência (DIP)** orienta tanto a estrutura interna do `ExecutionInvestigation` (`tools/platform/` nunca importa de `tools/<feature>/`) quanto a relação com ferramentas externas e uma eventual camada privada de gerenciamento.

## 1. Separação de Papéis em Integrações

| Elemento | Responsabilidade | O que NÃO deve conter |
| :--- | :--- | :--- |
| **Contrato da capacidade** | Define entradas, saídas, nível de risco (leitura vs mutação) e erros esperados. | Tokens, endpoints ou detalhes de CLI/MCP específico. |
| **Adaptador da ferramenta** | Traduz o contrato para uma CLI, API ou fonte local (ex.: `tools/execution-history/adapters/antigravity/`). | Regras de negócio de outras features. |
| **Resolução de configuração** | Resolve caminhos e preferências por precedência determinística (CLI > env > manifesto > derivação). | Segredos literais hardcoded. |
| **Resolução autorizada de credenciais** | Consulta fontes seguras do ambiente apenas no momento da execução autorizada, sem expor valores brutos em logs ou contexto de agentes. | Um arquivo único centralizando todas as chaves em texto claro. |
| **Política de autorização** | Delimita o que pode rodar automaticamente (leitura) vs o que exige confirmação humana (mutações externas). | Suposições implícitas. |
| **Resultado e evidência** | Retorna estrutura JSON verificável e sanitizada antes de persistir em disco. | Credenciais ou caminhos pessoais em artefatos públicos. |

## 2. Aplicação no Núcleo

- `tools/platform/quality-checks.mjs` e `tools/sandbox/probe.mjs` permitem injeção de probes (`probeCmd`, `checkKvm`) para testes determinísticos sem acoplar a lógica de decisão ao binário real do sistema operacional.
- `tools/execution-history/` isola a leitura de fontes específicas do provedor em `adapters/antigravity/`, mantendo `pipeline.mjs`, `processing/` e `storage/` independentes do provedor.
