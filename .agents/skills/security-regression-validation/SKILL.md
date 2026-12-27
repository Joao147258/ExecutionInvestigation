---
name: security-regression-validation
description: >-
  Use esta skill para verificar se alterações em scripts, workflows ou handlers
  introduzem vulnerabilidades ou comprometem controles de segurança existentes.
---

# Validação de Regressão de Segurança (`security-regression-validation`)

## 1. Visão Geral e Entradas
- **Objetivo Operacional**: Avaliar a superfície afetada por alterações, validar fronteiras de confiança com cenários negativos controlados e documentar riscos residuais.
- **Entradas Requeridas**: Arquivos modificados, superfície de entrada (CLI, bridge, filesystem, subprocessos, workflows) e controles existentes.
- **Pré-condições**: Acesso aos verificadores `scripts/verify-security.mjs`, `scripts/verify-portability.mjs` e `scripts/verify-containers.mjs`.

## 2. Procedimento Passo a Passo
1. Identificar a superfície afetada.
2. Mapear as fronteiras de confiança (`docs/architecture/trust-boundaries.md`).
3. Identificar os controles de segurança existentes (`assertConfinedPath`, allowlists, sanitizadores, `QG-SEC`).
4. Investigar as entradas não confiáveis.
5. Avaliar filesystem, subprocessos (`spawnSync` sem shell) e permissões.
6. Avaliar exposição de segredos (`node scripts/verify-security.mjs --target .`).
7. Definir cenários negativos controlados (path traversal, symlink escape, argumentos maliciosos).
8. Executar testes em ambiente isolado e autorizado (`os.tmpdir()`).
9. Verificar a recusa esperada e códigos de saída.
10. Investigar falhas ou efeitos colaterais.
11. Classificar os resultados (vulnerabilidade confirmada, risco potencial, falso positivo, limitação).
12. Registrar evidências e riscos residuais.

## 3. Matriz de Erros e Recuperação
| Falha / Sintoma Comum | Causa Raiz Provável | Procedimento de Correção |
| :--- | :--- | :--- |
| Aceitação de `../` ou symlink externo | Falta de `assertConfinedPath` ou `realpathSync` | Aplicar confinamento de caminho antes de qualquer leitura/escrita. |
| Interpolação de entrada em shell | Uso de `exec`/`execSync` ou string concatenada | Migrar para `spawnSync(cmd, argsArray)` sem shell. |
| Vazamento de segredo/caminho local | Fixture ou código contendo token ou `/home/<user>/` | Substituir por fixture sintética segura e reexecutar `QG-SEC`/`QG-PORT`. |

## 4. Segurança e Privilégio Mínimo
- Não utilizar credenciais reais em fixtures.
- Não executar cenários destrutivos no ambiente pessoal.
- Não enfraquecer políticas para facilitar a execução.
- Não declarar segurança absoluta com base em resultados parciais.

## 5. Critérios de Conclusão e Referências
- **Critérios de conclusão**: Os controles afetados foram avaliados e suas limitações estão explicitamente documentadas.
- **Referências**: [SECURITY.md](../../../SECURITY.md), [Política de Governança](../../../docs/validation/script-governance-policy.md).
