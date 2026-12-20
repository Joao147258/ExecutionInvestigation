# Integração com Camada Externa de Gerenciamento

O `ExecutionInvestigation` foi projetado para ser **100% independente** de qualquer diretório privado de gerenciamento externo. Entretanto, uma camada privada externa (por exemplo, um workspace de gerenciamento do mantenedor) pode consumir suas capacidades determinísticas sem criar acoplamento reverso.

## 1. Pontos de Entrada Consumíveis Externamente

- **Diagnóstico e Inventário:** `node bin/dev-base.mjs machine|projects|investigate ... --json`
- **Investigação de Históricos:** `node bin/eh-inspect.mjs --workspace <dir> --list|--inspect|--export`
- **Quality Gates:** `node scripts/verify-all.mjs --target <dir> --profile fast|full|consumer|release`
- **Starter Kit:** `node scripts/starter-kit/init.mjs --target <dir> --modules ... --plan|--apply`

## 2. Regras de Isolamento

- O `ExecutionInvestigation` **nunca** referencia caminhos privados externos, credenciais do mantenedor ou arquivos fora do próprio repositório.
- Inspeções e execuções de `verify-all.mjs` sobre projetos são **somente leitura** nos alvos; evidências de investigação devem ser gravadas apenas em `--output-dir` externo.
