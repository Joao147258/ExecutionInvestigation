---
name: script-engineering
description: >-
  Use esta skill para especificar, implementar, modificar ou revisar scripts de
  automação, validação, teste, diagnóstico, segurança, provisionamento e operações.
---

# Engenharia de Scripts (`script-engineering`)

## 1. Visão Geral e Entradas
- **Objetivo Operacional**: Especificar, implementar, modificar ou revisar scripts com responsabilidade definida, portabilidade, contrato verificável, testes proporcionais e tratamento explícito de falhas.
- **Entradas Requeridas**: Demanda do script, categoria funcional, escopo de execução (`PORTABLE`, `LOCAL_ONLY`, `CI_ONLY`, `LAB_ONLY`, `ENVIRONMENT_SPECIFIC`) e arquivos-alvo.
- **Pré-condições**: Consulta prévia à [Política de Governança de Scripts](../../../docs/validation/script-governance-policy.md) e ao [Contrato de Governança](../../../docs/contracts/script-governance.contract.json).

## 2. Procedimento Passo a Passo
1. Investigar scripts e abstrações existentes (`scripts/verify-scripts.mjs`, `tools/platform/index.mjs`).
2. Identificar a responsabilidade da alteração.
3. Classificar o escopo de execução (`PORTABLE`, `LOCAL_ONLY`, `CI_ONLY`, `LAB_ONLY`, `ENVIRONMENT_SPECIFIC`).
4. Mapear entradas, saídas, dependências e permissões.
5. Verificar a portabilidade (`REG-SCR-001`, `REG-SCR-002`).
6. Definir códigos de saída (`0` sucesso, `1` falha/violação, `2` bloqueio/uso inválido).
7. Definir tratamento de erros sem ocultação.
8. Identificar efeitos colaterais e garantir limpeza de temporários.
9. Definir cenários de testes positivos e negativos (`REG-SCR-009`).
10. Implementar utilizando os mecanismos existentes (`tools/platform/fs-safe.mjs`, `cli-args.mjs`).
11. Documentar decisões relevantes (`@fileoverview`/JSDoc e contrato).
12. Executar os testes (`node --test`, `node scripts/verify-scripts.mjs --target .`).
13. Registrar evidências e limitações.

## 3. Matriz de Erros e Recuperação
| Falha / Sintoma Comum | Causa Raiz Provável | Procedimento de Correção |
| :--- | :--- | :--- |
| `SCR-001` / `SCR-005` em `QG-SCRIPT` | Falta `@fileoverview`/cabeçalho ou caminho pessoal hardcoded | Declarar responsabilidade no cabeçalho e resolver caminhos via `import.meta.url` ou `--target`. |
| `SCR-008` em script shell | Ausência de `set -e` / `set -euo pipefail` | Adicionar tratamento explícito de falha no início do script `.sh`. |
| Violação de fronteira FMA (`QG-ARCH`) | Script ou feature importando camada proibida | Extrair núcleo para `tools/<feature>/` e importar via `index.mjs`. |

## 4. Segurança e Privilégio Mínimo
- Não introduzir caminhos particulares.
- Não utilizar dependências implícitas.
- Não duplicar capacidades existentes.
- Não ocultar erros.
- Não corrigir silenciosamente violações em scripts de validação.
- Não enfraquecer testes para obter aprovação.
- Não introduzir dependências externas sem justificativa.

## 5. Critérios de Conclusão e Referências
- **Critérios de conclusão**: O script possui responsabilidade definida, contrato verificável, documentação, testes proporcionais, tratamento de falhas e execução compatível com seu escopo declarado.
- **Referências**: [Guia de Desenvolvimento de Scripts](../../../docs/how-to/script-development.md), [Política de Governança](../../../docs/validation/script-governance-policy.md).
