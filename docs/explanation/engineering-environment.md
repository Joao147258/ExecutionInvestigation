# Camada Externa de Gerenciamento de Engenharia (Conceito)

> **Escopo:** Este documento apresenta o conceito arquitetural de uma camada privada e independente de gerenciamento de engenharia (referida conceitualmente como `.ambiente`). O uso dessa camada é **estritamente opcional** e **não** constitui pré-requisito para instalar ou executar o `ExecutionInvestigation` nem qualquer projeto consumidor.

---

## 1. Motivação: Separar Gerenciamento, Desenvolvimento e Experimentação

À medida que um ambiente de engenharia cresce com múltiplos repositórios, surgem responsabilidades que não pertencem a nenhuma aplicação individual:

- Diagnóstico de runtimes e higiene do ambiente Linux.
- Investigação técnica externa de repositórios e históricos de execução.
- Centralização lógica de integrações (provedores Git, hospedagem, deploy, servidores MCP).
- Laboratórios descartáveis em Docker e sessões isoladas em sandboxes.
- Homologação independente e governança transversal de ferramentas.

Misturar essas responsabilidades dentro dos projetos de aplicação gera acoplamento, duplicação de scripts e risco de vazamento de configurações privadas. A solução conceitual é manter o **`.ambiente`** como uma camada externa privada, consumindo o **`ExecutionInvestigation`** como fornecedor público de capacidades determinísticas.

---

## 2. Relação entre Projeto Público, Ambiente Privado e Aplicações

```mermaid
flowchart TB
  subgraph Private["Camada Externa Privada (.ambiente — Opcional)"]
    direction TB
    Policy["Políticas de Autorização"]
    Contracts["Contratos de Capacidades e DIP"]
    Adapters["Adaptadores de Provedores e MCPs"]
    CredResolver["Resolução Sob Demanda de Credenciais"]
    Labs["Laboratórios e Homologação"]
  end

  subgraph Public["ExecutionInvestigation (Público e Portátil)"]
    CLI["CLIs Determinísticas (dev-base / eh-inspect)"]
    Gates["Quality Gates e Verificadores FMA"]
    StarterKit["Starter Kit Composável"]
  end

  subgraph Apps["Projetos Consumidores (Autônomos)"]
    AppA["Projeto A (aberto e desenvolvido diretamente)"]
    AppB["Projeto B (aberto e desenvolvido diretamente)"]
  end

  Contracts --> Adapters
  Adapters --> CredResolver
  Adapters --> CLI
  Adapters --> Gates
  CLI -. "inspeção externa somente leitura" .-> AppA
  CLI -. "inspeção externa somente leitura" .-> AppB
  StarterKit -. "bootstrap inicial opcional" .-> AppB
```

### Garantias de Fronteira

- **Projetos continuam autônomos:** qualquer projeto consumidor é aberto, compilado e testado diretamente no seu próprio workspace, sem depender do `.ambiente` nem do `ExecutionInvestigation` em runtime.
- **Portabilidade do projeto público:** o `ExecutionInvestigation` nunca publica nem referencia caminhos reais do mantenedor, inventários privados, credenciais, endpoints particulares, políticas internas ou logs reais.
- **Zero duplicação de motor:** a camada privada consome o `ExecutionInvestigation` por CLI e contratos públicos, sem copiar seu código-fonte.

---

## 3. Separação entre Compartilhado e Particular

| Natureza | Onde reside | Versionamento |
| :--- | :--- | :--- |
| Ferramentas determinísticas, FMA, quality gates e templates genéricos | `ExecutionInvestigation` | Público e portátil |
| Políticas pessoais, inventário de projetos privados, adaptadores privados e registros locais | `.ambiente` (camada privada do mantenedor) | Exclusivamente local / privado |
| Código de negócio, dependências e harness de cada aplicação | Repositório de cada projeto | Próprio de cada projeto |
