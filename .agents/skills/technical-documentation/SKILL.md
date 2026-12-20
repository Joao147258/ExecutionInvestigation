---
name: technical-documentation
description: >-
  Use esta skill quando escrever ou revisar documentação geral (Diátaxis), documentação
  individual de tools/*/README.md ou JSDoc inline no ExecutionInvestigation.
---

# Manutenção de Documentação Técnica e JSDoc

## 1. Visão Geral e Entradas
- **Objetivo Operacional**: Manter `README.md`, `docs/` (Diátaxis), `tools/*/README.md` e JSDoc inline consistentes com o código e verificáveis por `verify-docs.mjs`.
- **Entradas Requeridas**: Arquivos de documentação, código-fonte em `tools/`, `scripts/` e `bin/`.
- **Pré-condições**: Alterações de código ou contratos já definidas.

## 2. Procedimento Passo a Passo
1. **Passo 1: Mapear Camadas Diátaxis**:
   - `docs/explanation/`: conceitos e fundamentos (FMA).
   - `docs/how-to/`: guias operacionais orientados a tarefa.
   - `docs/reference/`: contratos CLI, catálogo de ferramentas, fontes técnicas.
   - `docs/adr/`: registros de decisões arquiteturais.
2. **Passo 2: Atualizar Documentação Individual e JSDoc**:
   - Garantir em `tools/*/README.md`: finalidade, responsabilidades, limites, contratos, exemplos sintéticos, erros, efeitos colaterais e comandos de validação.
   - Documentar em JSDoc: intenção, invariantes, confinamento de paths e distinção atomicidade vs durabilidade.
3. **Passo 3: Validar Links e Portabilidade**:
   ```bash
   node scripts/verify-docs.mjs --target . && node scripts/verify-portability.mjs --target .
   ```

## 3. Matriz de Erros e Recuperação
| Falha / Sintoma Comum | Causa Raiz Provável | Procedimento de Correção |
| :--- | :--- | :--- |
| `BROKEN_INTERNAL_LINK` | Link relativo apontando para arquivo movido/inexistente | Corrigir caminho relativo ou criar o documento referenciado. |
| `MISSING_OR_EMPTY_DOC` | Arquivo de documentação vazio | Preencher conteúdo técnico real ou remover stub desnecessário. |

## 4. Segurança e Privilégio Mínimo
- Não criar arquivos vazios (`.gitkeep` ou stubs) apenas para preencher estrutura.
- Não incluir caminhos reais do mantenedor em exemplos.

## 5. Referências e Recursos Relacionados
- `scripts/verify-docs.mjs` e `docs/ARCHITECTURE.md`.
