# Checklist de Publicação no GitHub

## 1. Verificações Automatizadas Obrigatórias

```bash
node scripts/build-starter-kit.mjs
node scripts/verify-all.mjs --target . --profile release
node --test tests/*/*.test.mjs
```

## 2. Auditoria de Segurança e Conteúdo

- [x] `QG-SEC` (`verify-security.mjs`) sem segredos, tokens ou `.env` expostos.
- [x] `QG-VER` (`verify-versioning.mjs --check-dist --check-history`) sem arquivos privados rastreados, staged, distribuídos ou no histórico Git.
- [x] `QG-PORT` (`verify-portability.mjs`) sem caminhos pessoais (`/home/<user>/`) ou vazamentos de harness privado.
- [x] `QG-PUB` (`verify-publication.mjs`) confirma presença de `README.md`, `CONTRIBUTING.md`, `SECURITY.md`, `CHANGELOG.md` e `.gitignore`.
- [x] `git ls-files -z` livre de `records/`, `.local/`, backups ou históricos reais de conversas.
- [ ] **Decisão humana pendente:** criação do arquivo `LICENSE` pelo mantenedor (ex.: MIT, Apache-2.0 ou BSD-3-Clause).

## 3. Proteção de Branch Recomendada no GitHub

Configure na branch `main` (Settings -> Branches -> Branch protection rules):
- Exigir Pull Request antes de merge.
- Exigir status check obrigatório do workflow `CI` (`.github/workflows/ci.yml`), job `verify`.
- Bloquear force-push e deleção da branch `main`.
