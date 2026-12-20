# Tutorial: Primeira Validação FMA

Aprenda a executar o verificador declarativo FMA e interpretar seus relatórios.

## Passos

1. **Inspecione o manifesto FMA do repositório:**
   Consulte [fma.config.json](../../fma.config.json) para ver `roots`, `layers.app`, `layers.platform`, `layers.features`, `enforceAppUsesFeatureEntrypoint` e `dynamicImportPolicy`.

2. **Execute a verificação de fronteiras:**
   ```bash
   node scripts/verify-boundaries.mjs --target .
   ```
   **Saída esperada:** `"status": "PASS"`, `"configMode": "declarative"`, `"checkedFiles"` >= 77 e `"violations": []`.

3. **Como ler uma violação:**
   Cada item em `violations` informa:
   - `rule`: identificador da regra (ex.: `FMA_PLATFORM_TO_FEATURE`, `FMA_FEATURE_TO_APP`, `FMA_CROSS_FEATURE_INTERNAL`, `FMA_REEXPORT_BYPASS`, `FMA_DEPENDENCY_CYCLE`).
   - `file` e `line`: origem exata do import/export.
   - `specifier` e `resolvedTarget`: destino resolvido.
   - `recommendation`: orientação objetiva de correção.
