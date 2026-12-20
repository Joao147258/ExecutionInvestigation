# Guia de Integração em Projetos Existentes

## 1. Simular Conflitos com `--plan`

Em um repositório já existente, execute sempre `--plan` primeiro para identificar arquivos pré-existentes que colidam com entradas `managed`:

```bash
node scripts/starter-kit/init.mjs \
  --target /caminho/projeto-existente \
  --modules base,fma,validation \
  --plan
```

## 2. Aplicar sem Sobrescrever Customizações

- Arquivos `scaffold` pré-existentes (`README.md`, `AGENTS.md`, `.gitignore`) recebem `SKIP_EXISTING_SCAFFOLD` e **não** são sobrescritos.
- Se houver conflito `EXISTING_UNMANAGED_FILE`, resolva manualmente antes de rodar `--apply` (ou use `--force` apenas após revisar o backup).

## 3. Adoção Gradual da FMA

Crie `fma.config.json` apontando para os diretórios reais do projeto e valide:

```bash
node scripts/verify-boundaries.mjs --target /caminho/projeto-existente
```
