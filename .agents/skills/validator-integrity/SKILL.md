---
name: validator-integrity
description: >-
  Use esta skill para verificar a integridade, cobertura e capacidade real de
  detecção dos validadores e Quality Gates por meio de mutações negativas.
---

# Integridade de Validadores (`validator-integrity`)

## 1. Visão Geral e Entradas
- **Objetivo Operacional**: Comprovar que validadores e Quality Gates realmente detectam violações do seu escopo sem falso `PASS`, bypass silencioso ou enfraquecimento de regras.
- **Entradas Requeridas**: Validador alvo, regra/contrato protegido (`validation.policy.json`, `script-governance.contract.json`) e Quality Gate associado.
- **Pré-condições**: Acesso a `scripts/verify-meta.mjs` e diretório temporário isolado (`os.tmpdir()`).

## 2. Procedimento Passo a Passo
1. Identificar o princípio que o validador pretende proteger.
2. Identificar seu contrato (`validation.policy.json`, `fma.config.json`, `script-governance.contract.json`).
3. Investigar como ele detecta violações no código-fonte.
4. Verificar sua associação aos Quality Gates em `scripts/verify-all.mjs`.
5. Identificar cenários positivos e negativos existentes.
6. Criar violações controladas exclusivamente em fixtures ou ambientes isolados (`os.tmpdir()`).
7. Demonstrar que violações válidas são detectadas (executar `node scripts/verify-meta.mjs --target .`).
8. Demonstrar que estados válidos são aceitos.
9. Verificar códigos de saída (`0` para `PASS`, `1` para `FAIL`, `2` para `BLOCKED`).
10. Avaliar possibilidades de desativação ou bypass indevido (ex.: `0` arquivos retornando `PASS`).
11. Identificar falsos positivos e limitações conhecidas.
12. Registrar a cobertura efetiva.

## 3. Matriz de Erros e Recuperação
| Falha / Sintoma Comum | Causa Raiz Provável | Procedimento de Correção |
| :--- | :--- | :--- |
| Validador retorna `PASS` com 0 arquivos | Falta guarda de inventário vazio | Retornar `BLOCKED` ou `NOT_APPLICABLE` conforme contrato; nunca `PASS`. |
| Mutação negativa não detectada em `QG-META` | Regex/AST permissiva ou exceção ampla | Corrigir regra de detecção e manter fixture negativa permanente. |
| Baseline oculta regressão em arquivo novo | Arquivo não incluído em `strictPaths` | Garantir bloqueio estrito para novos módulos ou violações críticas. |

## 4. Segurança e Privilégio Mínimo
- **Regra fundamental**: A existência de um script de validação não comprova que o princípio correspondente está protegido.
- Nunca introduzir mutações de teste no working tree versionado; usar exclusivamente `os.tmpdir()` com limpeza em `finally`.

## 5. Critérios de Conclusão e Referências
- **Critérios de conclusão**: Existe evidência de que o validador detecta as violações pertencentes ao seu escopo, sem aprovação artificial de falhas.
- **Referências**: [ADR-005](../../../docs/adr/ADR-005-artifact-governance-and-validation-feature.md), [Estratégia de Validação](../../../docs/validation/validation-strategy.md).
