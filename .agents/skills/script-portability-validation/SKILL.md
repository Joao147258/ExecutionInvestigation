---
name: script-portability-validation
description: >-
  Use esta skill para identificar dependências indevidas do ambiente local e
  validar a execução de scripts em ambientes temporários limpos e independentes.
---

# Validação de Portabilidade de Scripts (`script-portability-validation`)

## 1. Visão Geral e Entradas
- **Objetivo Operacional**: Identificar dependências implícitas da estação do desenvolvedor e comprovar que scripts portáveis funcionam a partir de checkout limpo.
- **Entradas Requeridas**: Caminho do script ou diretório alvo e escopo declarado (`PORTABLE`, `CI_ONLY`, `LOCAL_ONLY`, `LAB_ONLY`, `ENVIRONMENT_SPECIFIC`).
- **Pré-condições**: Acesso de leitura ao repositório e permissão para criar diretório temporário em `os.tmpdir()`.

## 2. Procedimento Passo a Passo
1. Identificar caminhos absolutos e referências dependentes do host (ex.: `node scripts/verify-portability.mjs --target .`).
2. Investigar como esses caminhos são utilizados antes de classificá-los como violações (diferenciar referência documental de dependência operacional).
3. Identificar dependências de arquivos ignorados pelo Git (`.local/`, `records/`, `.env`).
4. Verificar dependências de configurações globais.
5. Identificar suposições sobre o diretório de trabalho (`process.cwd()`).
6. Avaliar dependências de instalações e autenticações locais.
7. Criar um ambiente temporário isolado em `os.tmpdir()`.
8. Executar a capacidade a partir de um estado limpo (modelo `tests/integration/clean-clone.test.mjs`).
9. Quando aplicável, testar com um diretório `HOME` temporário.
10. Executar em diretórios de trabalho diferentes.
11. Testar a ausência de recursos opcionais.
12. Registrar dependências legítimas e indevidas, garantindo limpeza do diretório temporário.

## 3. Matriz de Erros e Recuperação
| Falha / Sintoma Comum | Causa Raiz Provável | Procedimento de Correção |
| :--- | :--- | :--- |
| `PERSONAL_PATH` em `QG-PORT` | Caminho `/home/<user>/` ou similar no código | Substituir por resolução dinâmica (`import.meta.url`, `--target`, `os.tmpdir()`). |
| Falha fora da raiz do repo | Script assume `process.cwd()` igual à raiz | Resolver raiz a partir do módulo ou parâmetro explícito `--target`. |
| Falha com `HOME` temporário | Dependência oculta de `~/.ambiente` ou `~/.gemini` | Provisionar fixture em `os.tmpdir()` ou classificar como `LOCAL_ONLY` se legítimo. |

## 4. Segurança e Privilégio Mínimo
- **Regra fundamental**: A CI não pode exigir a existência de qualquer estrutura particular da máquina do desenvolvedor. Estruturas necessárias aos testes deverão ser versionadas como fixtures apropriadas ou provisionadas explicitamente durante sua execução.
- Nunca acessar diretórios privados reais como fixture de teste (`REG-SCR-004`).

## 5. Critérios de Conclusão e Referências
- **Critérios de conclusão**: O script funciona dentro do escopo declarado sem depender de recursos particulares não provisionados.
- **Referências**: [Política de Governança](../../../docs/validation/script-governance-policy.md), [Guia de Homologação](../../../docs/how-to/real-usage-homologation.md).
