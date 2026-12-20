# Camada Externa de Gerenciamento de Engenharia (Conceito)

> **Escopo:** Este documento apresenta o conceito arquitetural de uma camada privada e independente de gerenciamento de engenharia — usando *Engineering Control Plane* apenas como analogia didática, sem vinculação a qualquer plataforma padronizada externa. O uso dessa camada é **opcional** e **não** constitui pré-requisito para instalar ou executar o `InvestigationExecute`.

---

## 1. Motivação: Separar Gerenciamento de Desenvolvimento

À medida que um ecossistema de software cresce com múltiplos projetos e agentes de IA, surgem responsabilidades que não pertencem a nenhuma aplicação individual:

- Diagnóstico de runtimes e higiene do ambiente Linux.
- Investigação técnica externa de repositórios e históricos de execução.
- Orquestração de integrações externas (provedores Git, hospedagem, deploy, MCPs).
- Laboratórios descartáveis em Docker e sessões isoladas em sandboxes.
- Homologação independente e validação cruzada de projetos.

Misturar essas responsabilidades dentro do código-fonte ou do harness de cada aplicação gera acoplamento, duplicação de scripts e dispersão de configurações. A solução conceitual é **externalizar** o gerenciamento para um ambiente privado próprio do mantenedor, mantendo o `InvestigationExecute` como fornecedor público de capacidades determinísticas.

---

## 2. Relação entre Projeto Público, Ambiente Privado e Aplicações

```mermaid
flowchart TB
  subgraph Private["Camada Privada de Gerenciamento (Opcional)"]
    direction TB
    Policy["Políticas de Autorização (R0..R4)"]
    Contracts["Contratos de Capacidades e DIP"]
    Adapters["Adaptadores de Provedores e MCPs"]
    CredResolver["Resolução Nativa de Credenciais"]
    Labs["Laboratórios Docker e Perfis SBX"]
  end

  subgraph Public["InvestigationExecute (Público e Portátil)"]
    CLI["CLIs Determinísticas (dev-base / eh-inspect)"]
    Gates["Quality Gates e Verificadores FMA"]
    StarterKit["Starter Kit Composável"]
  end

  subgraph Apps["Projetos de Aplicação (Autônomos)"]
    AppA["Projeto A (arquitetura e runtime próprios)"]
    AppB["Projeto B (arquitetura e runtime próprios)"]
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

- **Independência dos projetos:** os projetos de aplicação continuam compilando, testando e sendo abertos diretamente sem depender da existência da camada privada ou do `InvestigationExecute` em runtime.
- **Portabilidade do projeto público:** o `InvestigationExecute` nunca referencia caminhos locais, credenciais, provedores ou inventários particulares da máquina do mantenedor.
- **Zero duplicação de motor:** a camada privada consome o `InvestigationExecute` por referência externa (CLI e contratos), sem copiar seu código-fonte.

---

## 3. Centralização Lógica de Integrações e Inversão de Dependência

Em vez de agentes de IA conhecerem endpoints, variáveis de ambiente ou caminhos de tokens, a camada de gerenciamento aplica **Inversão de Dependência (DIP)**:

1. **Contratos abstratos:** definem capacidades como `repository.status`, `deployment.status`, `hosting.status`, `project.inspect` ou `laboratory.plan`, com níveis de risco explícitos (leitura vs mutação).
2. **Adaptadores isolados:** encapsulam as particularidades de cada CLI ou servidor MCP externo.
3. **Resolução sob demanda de credenciais:** verifica metadados e permissões nas fontes nativas do sistema operacional apenas no momento da execução autorizada, sem expor valores brutos ao contexto dos agentes ou gravá-los em logs e históricos.

---

## 4. Papel dos Agentes, Docker e Sandboxes

- **Agentes de IA:** atuam na interpretação de evidências, formulação de hipóteses e escolha de capacidades, limitados por políticas determinísticas de autorização.
- **Docker (Laboratórios):** fornece ambientes reproduzíveis e descartáveis (redes isoladas, volumes nomeados, limites de recursos e limpeza seletiva por labels) para reproduzir falhas e testar compatibilidade sem afetar containers de projetos reais.
- **Sandboxes (`sbx`):** oferecem isolamento de execução para investigações e revisões independentes, mantendo configurações sensíveis e credenciais do host fora do alcance do agente confinado.

---

## 5. Separação entre Compartilhado e Particular

| Natureza | Onde reside | Versionamento |
| :--- | :--- | :--- |
| Ferramentas determinísticas, FMA, quality gates e templates genéricos | `InvestigationExecute` | Público e portátil |
| Políticas pessoais, inventário de raízes, adaptadores privados e registros locais | Camada privada de gerenciamento | Exclusivamente local / privado |
| Código de negócio, dependências e harness de cada aplicação | Repositório de cada projeto | Próprio de cada projeto |
