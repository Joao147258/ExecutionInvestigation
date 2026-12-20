# Tutorial: Primeira Investigação

Aprenda a coletar evidências técnicas de um repositório sem modificá-lo.

## Passos

1. **Escolha um diretório de saída externo ao workspace investigado** (ex.: `/tmp/ei-tutorial-out`). O comando recusa gravar dentro do próprio workspace (`OUTPUT_DIR_INSIDE_WORKSPACE`).

2. **Execute a coleta:**
   ```bash
   node bin/dev-base.mjs investigate collect \
     --workspace . \
     --topic diagnostico-inicial \
     --output-dir /tmp/ei-tutorial-out \
     --json
   ```

3. **Inspecione os artefatos gerados:**
   ```bash
   ls -la /tmp/ei-tutorial-out/diagnostico-inicial/
   ```
   Serão gerados `evidence.json` (dados estruturados sanitizados) e `investigation.md` (roteiro com seções de evidências, hipóteses, reprodução e verificação).

4. **Consulte históricos de execução (somente leitura):**
   ```bash
   node bin/eh-inspect.mjs --workspace . --list
   ```

5. **Limpe o diretório temporário quando concluir:**
   ```bash
   rm -rf /tmp/ei-tutorial-out
   ```
