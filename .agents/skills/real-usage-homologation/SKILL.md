---
name: real-usage-homologation
description: >-
  Use esta skill para verificar o comportamento do software pela perspectiva do
  consumidor em condições representativas de uso real, fora da árvore de dev.
---

# Homologação de Uso Real (`real-usage-homologation`)

## 1. Visão Geral e Entradas
- **Objetivo Operacional**: Comprovar o comportamento do software em condições representativas de uso real, utilizando interfaces públicas, artefatos distribuíveis e cenários negativos em ambiente limpo.
- **Entradas Requeridas**: Caso de uso do consumidor, interface pública (`bin/dev-base.mjs`, `bin/eh-inspect.mjs`, `scripts/starter-kit/init.mjs`) ou artefato (`dist/starter-kit/`).
- **Pré-condições**: Build atualizado (`node scripts/build-starter-kit.mjs` quando aplicável) e acesso a `os.tmpdir()`.

## 2. Procedimento Passo a Passo
1. Identificar o consumidor e o caso de uso.
2. Identificar a interface pública utilizada.
3. Definir o cenário operacional.
4. Preparar um ambiente limpo em `os.tmpdir()`.
5. Provisionar os pré-requisitos (e `HOME` temporário quando aplicável).
6. Instalar o artefato real quando aplicável (`dist/starter-kit/` via `scripts/starter-kit/init.mjs`).
7. Executar a interface pública fora da raiz do repositório.
8. Validar resultados e efeitos colaterais.
9. Investigar divergências.
10. Executar cenários negativos (`REG-SCR-009`: config ausente/inválida, espaços em caminhos, permissões).
11. Verificar a remoção ou limpeza dos recursos.
12. Classificar o nível de realismo da execução (`REG-SCR-008`).
13. Registrar evidências.
14. Identificar pendências de homologação (ex.: laboratório real `sbx`).

## 3. Matriz de Erros e Recuperação
| Falha / Sintoma Comum | Causa Raiz Provável | Procedimento de Correção |
| :--- | :--- | :--- |
| Erro de módulo ausente fora da raiz | Artefato distribuído depende da árvore de desenvolvimento | Corrigir empacotamento em `scripts/build-starter-kit.mjs` e validar com `QG-DIST`. |
| Mock reportado como integração real | Falta de classificação explícita de realismo | Reclassificar para `simulated_integration` e registrar pendência de laboratório. |
| Resíduos após execução | Falta de bloco `finally` ou `--uninstall` incompleto | Garantir limpeza determinística de temporários e backups. |

## 4. Segurança e Privilégio Mínimo
- Não confundir testes unitários com homologação.
- Não utilizar configurações privadas verdadeiras quando fixtures forem suficientes.
- Não simular resultados de sucesso para componentes reais não executados.
- Não declarar integração real com base exclusivamente em mocks.
- Não considerar a existência de um comando comprovação de seu funcionamento.

## 5. Critérios de Conclusão e Referências
- **Critérios de conclusão**: O comportamento foi demonstrado por uma execução representativa do caso de uso, com evidências e limitações explícitas.
- **Referências**: [Guia de Homologação de Uso Real](../../../docs/how-to/real-usage-homologation.md).
