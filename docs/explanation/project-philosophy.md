# Filosofia do ExecutionInvestigation

## 1. Problema de Origem

Equipes e desenvolvedores individuais que trabalham em múltiplos repositórios com apoio de agentes de IA enfrentam quatro fontes de degradação:
- **Dispersão operacional:** scripts de diagnóstico, checagens Git e utilitários ficam duplicados e divergentes entre projetos.
- **Governança baseada apenas em prompts:** instruções textuais são esquecidas ou contornadas quando não há verificadores determinísticos.
- **Acoplamento entre gerenciamento e aplicação:** ferramentas de controle e experimentos acabam virando dependências ou poluindo o código de produção.
- **Perda ou vazamento de evidências:** investigações técnicas e históricos de execução ou se perdem ou vazam segredos/caminhos pessoais.

## 2. Princípios Fundamentais

1. **Determinismo nas verificações:** toda regra objetivamente verificável (fronteiras FMA, sintaxe, links, hashes SHA-256, exclusões Git, confinamento de saída) é executada por código determinístico offline.
2. **Inversão de dependência (DIP):** camadas transversais e contratos de capacidades não dependem de implementações concretas nem de provedores específicos.
3. **Composição sobre monolitismo:** o Starter Kit permite adotar apenas os módulos necessários (`base`, `fma`, `containers`, `sandbox`, `validation`, `execution-history`), resolvendo dependências transitivas explicitamente.
4. **Separação entre observar, planejar, aplicar e verificar:** comandos de leitura não mutam alvos; mutações são precedidas por `--plan` e backup reversível; conclusões exigem evidência pós-edição.
5. **Autonomia delimitada:** coleta externa grava exclusivamente fora do workspace investigado (`assertExternalOutputDir`); ações no ambiente do host fora do repositório são Classe C e exigem autorização humana explícita.
6. **Independência de fornecedores:** zero dependências npm externas no núcleo, independência de modelos de IA e independência de harnesses específicos.
7. **Proporcionalidade arquitetural:** nenhuma camada, framework ou abstração é criada apenas para aparentar sofisticação.
