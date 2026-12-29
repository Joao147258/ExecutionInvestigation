---
name: code-review
description: >-
  Use esta skill para realizar revisão técnica independente e estritamente somente
  leitura de código Node.js 24 ESM puro, fronteiras FMA, contratos CLI, tratamento
  de erros, JSDoc e regressões no ExecutionInvestigation.
---

# Capacidade Operacional: code-review

## 1. Visão Geral e Pré-Requisitos

- **Objetivo**: Padronizar a auditoria read-only de código no ExecutionInvestigation com evidências objetivas por arquivo e linha, classificação rigorosa de severidade e verificação contra o checklist em references/review-checklist.md.
- **Especialização**: Auditoria técnica específica de ExecutionInvestigation: Node.js 24+ ESM puro sem dependências externas, perfil FMA (bin/, scripts/, tools/platform/, tools/*/), contratos JSON/CLI (exit codes 0/1/2), fs seguro, portabilidade (QG-PORT), JSDoc (QG-INLINE) e testes node:test.

### Entradas Requeridas
- Variáveis de ambiente e arquivos do workspace.

### Pré-condições
- Diretório de trabalho válido e ferramentas necessárias instaladas.

---

## 2. Procedimento Operacional Passo a Passo

### Passo 1: Etapa Operacional
Passo 1 (Leitura e Escopo): Identificar os arquivos modificados e consultar o checklist em [review-checklist.md](./references/review-checklist.md) sem alterar nenhum arquivo.

### Passo 2: Etapa Operacional
Passo 2 (Auditoria FMA e Runtime): Verificar uso exclusivo de Node.js built-ins (0 deps em package.json), imports entre camadas via index.mjs, tratamento explícito de falhas e edge cases, e confinamento de paths contra traversal.

### Passo 3: Etapa Operacional
Passo 3 (Auditoria de Portabilidade, JSDoc e Testes): Confirmar ausência de caminhos pessoais (/home/<user>/), presença de JSDoc nos exports públicos e cobertura de testes positivos/negativos em node:test.

### Passo 4: Etapa Operacional
Passo 4 (Emissão de Parecer): Classificar achados em Problema Confirmado, Risco Demonstrável, Possível Melhoria ou Preferência Estilística com Arquivo#Linha, Evidência, Impacto e Recomendação, finalizando com veredito inequívoco.

---

## 3. Verificação Mecânica e Validação de Sucesso
Para comprovar que o procedimento foi executado com êxito, execute:
- `node scripts/verify-skills.mjs --target .`
- `node scripts/verify-all.mjs --target . --profile full`

---

## 4. Matriz de Falhas e Procedimento de Recuperação
| Erro / Sintoma | Causa Provável | Procedimento de Correção |
| :--- | :--- | :--- |
| Erro de execução | Parâmetro inválido | Inspecionar logs e ajustar entrada |

---

## 5. Diretrizes de Segurança e Não-Destrutividade
- Privilégio mínimo: nunca expor senhas, tokens ou dados pessoais em arquivos ou saídas.
- Não executar comandos destrutivos sem verificação prévia e confirmação explícita.
