---
name: test-engineering
description: >-
  Use esta skill quando for criar ou ampliar testes em node:test e node:assert/strict,
  incluindo fixtures negativas arquiteturais, testes de regressão, isolamento e concorrência.
---

# Engenharia de Testes com `node:test`

## 1. Visão Geral e Entradas
- **Objetivo Operacional**: Construir suítes determinísticas em `node:test` + `node:assert/strict` cobrindo contratos, regressões, isolamento em `/tmp` e fixtures arquiteturais negativas.
- **Entradas Requeridas**: Módulo ou CLI a testar e especificações de comportamento esperado/falhas.
- **Pré-condições**: Node.js `>=24.0.0`; zero dependência de rede ou do diretório pessoal do mantenedor.

## 2. Procedimento Passo a Passo
1. **Passo 1: Isolar Sandbox Temporário**:
   - Criar diretório temporário único via `fs.mkdtempSync(path.join(os.tmpdir(), 'ie-test-'))` com limpeza garantida em `try ... finally`.
2. **Passo 2: Cobrir Casos Positivos e Negativos**:
   - Para verificadores (FMA, segurança, portabilidade), criar fixtures sintéticas válidas E deliberadamente inválidas, afirmando o código de regra exato (`rule`).
   - Para persistência e CLI, testar caminhos com espaços, Unicode, symlinks externos, rollback e idempotência.
3. **Passo 3: Executar e Verificar**:
   ```bash
   node --test tests/*/*.test.mjs
   ```
   - Confirmar 0 falhas, 0 testes ignorados (`skipped`) e nenhuma mutação residual no repositório (`git status`).

## 3. Matriz de Erros e Recuperação
| Falha / Sintoma Comum | Causa Raiz Provável | Procedimento de Correção |
| :--- | :--- | :--- |
| Teste vaza estado para `~/.config` | Teste não passou `--catalog` / `--backup-dir` / `homeDir` isolado | Injetar caminhos dentro do diretório `mkdtempSync`. |
| Falso `PASS` em fixture negativa | Asserção checou apenas `ok === false` sem validar `rule` | Verificar `violations.some(v => v.rule === 'REGRA_ESPERADA')`. |

## 4. Segurança e Privilégio Mínimo
- Nunca gravar arquivos de teste dentro de `~/.gemini/`, `~/.local/` ou fora de `os.tmpdir()`.
- Não usar segredos reais em fixtures de teste; gerar strings sintéticas claramente fictícias.

## 5. Referências e Recursos Relacionados
- `tests/boundaries/boundaries.test.mjs`, `tests/quality-gates/quality-gates.test.mjs` e `tests/security/linux-portability.test.mjs`.
