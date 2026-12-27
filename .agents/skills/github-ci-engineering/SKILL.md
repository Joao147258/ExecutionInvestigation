---
name: github-ci-engineering
description: >-
  Use esta skill para projetar, implementar, revisar ou aprimorar workflows do
  GitHub Actions autossuficientes, seguros e alinhados aos Quality Gates.
---

# Engenharia de CI no GitHub Actions (`github-ci-engineering`)

## 1. Visão Geral e Entradas
- **Objetivo Operacional**: Projetar ou revisar workflows do GitHub Actions reproduzíveis a partir de checkout limpo, com permissões mínimas e orquestrando scripts portáveis do repositório.
- **Entradas Requeridas**: Objetivo da rotina de CI, eventos disparadores e arquivos em `.github/workflows/`.
- **Pré-condições**: Conhecimento dos Quality Gates em `scripts/verify-all.mjs` e do [Guia de Integração Contínua](../../../docs/how-to/github-ci-integration.md).

## 2. Procedimento Passo a Passo
1. Investigar os workflows existentes (`.github/workflows/ci.yml`).
2. Consultar a documentação oficial do GitHub Actions aplicável.
3. Identificar o objetivo da rotina.
4. Mapear os eventos que deverão dispará-la (`push`, `pull_request`, `schedule`, `workflow_dispatch`).
5. Definir o ambiente de execução (`ubuntu-latest` para PRs externos).
6. Identificar os pré-requisitos.
7. Definir seu provisionamento explícito (`actions/setup-node`, `fetch-depth: 0` quando necessário).
8. Reutilizar scripts portáveis existentes (`scripts/build-starter-kit.mjs`, `scripts/verify-all.mjs`).
9. Aplicar permissões mínimas (`permissions: contents: read`, `persist-credentials: false`).
10. Avaliar a segurança das Actions externas (fixação por SHA completo imutável).
11. Proteger a execução de entradas não confiáveis (nunca interpolar `github.event.*` diretamente em shell).
12. Definir tratamento de falhas e timeouts (`timeout-minutes`).
13. Definir os resultados obrigatórios (status checks bloqueantes).
14. Verificar a reprodutibilidade a partir de checkout limpo.
15. Documentar as limitações da infraestrutura (ex.: `sbx`/KVM ausente na CI).
16. Registrar evidências.

## 3. Matriz de Erros e Recuperação
| Falha / Sintoma Comum | Causa Raiz Provável | Procedimento de Correção |
| :--- | :--- | :--- |
| Action referenciada por tag mutável | Uso de `@v4` em vez de SHA completo | Fixar o hash SHA-1 de 40 caracteres com comentário da versão. |
| Workflow depende de arquivo local | Caminho local ou arquivo ignorado pelo Git | Mover pré-requisito para fixture versionada ou passo de provisionamento explícito. |
| Regra de negócio presa ao YAML | Lógica complexa escrita em `run:` inline | Extrair para script portável em `scripts/` ou feature em `tools/`. |

## 4. Segurança e Privilégio Mínimo
- Não utilizar caminhos locais particulares.
- Não exigir configurações privadas.
- Não executar comandos privilegiados sem necessidade.
- Não utilizar runners pessoais para código não confiável.
- Não depender de caches para correção.
- Não ocultar falhas.
- Não tratar resultados ignorados como aprovação.
- Não concentrar regras do projeto exclusivamente em YAML.

## 5. Critérios de Conclusão e Referências
- **Critérios de conclusão**: O workflow pode ser executado no ambiente declarado a partir de um checkout limpo, possui pré-requisitos explícitos, permissões proporcionais e resultados verificáveis.
- **Referências oficiais**:
  - https://docs.github.com/en/actions
  - https://docs.github.com/en/actions/reference/security/secure-use
  - https://docs.github.com/en/code-security
  - https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets
- **Referências internas**: [Guia de Integração Contínua](../../../docs/how-to/github-ci-integration.md).
