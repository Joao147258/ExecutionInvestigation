/**
 * @fileoverview Validador estrutural e contratual de skills por perfil (`QG-SKILL`: `SKL-001`..`SKL-014`).
 *
 * Verifica existência de `SKILL.md`, frontmatter YAML, compatibilidade de nome,
 * referências internas quebradas, scripts referenciados inexistentes, caminhos pessoais
 * em skills distribuíveis, placeholders proibidos e seções proporcionais ao perfil.
 * Separa explicitamente validação estrutural de avaliação comportamental.
 */

import fs from 'node:fs';
import path from 'node:path';
import { buildValidationReport, loadValidationPolicy } from '../contracts/policy.mjs';

const PERSONAL_PATH_RE = /(?:\/home\/[a-zA-Z0-9._-]+\/|\/Users\/[a-zA-Z0-9._-]+\/|C:\\Users\\[a-zA-Z0-9._-]+\\)/;

function parseFrontmatter(content) {
  const m = content.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!m) return null;
  const fm = {};
  const lines = m[1].split(/\r?\n/);
  for (let i = 0; i < lines.length; i += 1) {
    const kv = lines[i].match(/^([a-zA-Z0-9_-]+):\s*(.*)$/);
    if (!kv) continue;
    const key = kv[1];
    let val = kv[2].trim();
    if (val === '>-' || val === '|') {
      const multi = [];
      while (i + 1 < lines.length && /^\s+/.test(lines[i + 1])) {
        i += 1;
        multi.push(lines[i].trim());
      }
      val = multi.join(' ');
    } else {
      val = val.replace(/^['"]|['"]$/g, '');
    }
    fm[key] = val;
  }
  return fm;
}

function detectSkillProfile(relPath, content) {
  if (relPath.startsWith('templates/') || relPath.startsWith('tools/starter-kit/skills/')) return 'template';
  if (/crit[eé]rio|checklist|procedimento|passo|executar/i.test(content)) return 'operational';
  return 'governance';
}

/**
 * Valida todas as skills em `.agents/skills`, `tools/starter-kit/skills` e `templates/starter-kit/skills` do alvo.
 *
 * @param {{ target: string, skillRoots?: string[] }} options Opções com diretório raiz e raízes opcionais de skills.
 * @returns {object} Relatório estruturado com violações, cobertura por perfil e estado comportamental separado.
 */
export function validateSkills({ target, skillRoots = ['.agents/skills', 'tools/starter-kit/skills', 'templates/starter-kit/skills'] }) {
  const root = path.resolve(target);
  if (!fs.existsSync(root)) {
    return { gateId: 'QG-SKILL', status: 'BLOCKED', ok: false, target: root, errors: [{ rule: 'TARGET_NOT_FOUND' }] };
  }

  const { policy } = loadValidationPolicy(root);
  const placeholders = policy.documentation?.forbiddenPlaceholders || ['TODO', 'TBD', 'FIXME', '{{', '<!-- Preencher'];
  const errors = [];
  const warnings = [];
  let totalSkills = 0;
  let validSkills = 0;
  const profileCounts = { operational: 0, governance: 0, template: 0 };

  for (const skillRootRel of skillRoots) {
    const skillRoot = path.join(root, skillRootRel);
    if (!fs.existsSync(skillRoot)) continue;

    for (const dir of fs.readdirSync(skillRoot).sort()) {
      const dirAbs = path.join(skillRoot, dir);
      if (!fs.statSync(dirAbs).isDirectory()) continue;
      totalSkills += 1;
      const skillFile = path.join(dirAbs, 'SKILL.md');
      const rel = `${skillRootRel}/${dir}/SKILL.md`;

      if (!fs.existsSync(skillFile)) {
        errors.push({ file: rel, rule: 'SKL-001', message: 'Skill sem arquivo principal SKILL.md.' });
        continue;
      }

      const content = fs.readFileSync(skillFile, 'utf8');
      const fm = parseFrontmatter(content);
      const profile = detectSkillProfile(rel, content);
      profileCounts[profile] = (profileCounts[profile] || 0) + 1;

      const beforeErrCount = errors.length;

      if (!fm) {
        errors.push({ file: rel, rule: 'SKL-002', message: 'Frontmatter YAML ausente ou inválido.' });
      } else {
        if (fm.name !== dir) {
          errors.push({ file: rel, rule: 'SKL-003', message: `Nome "${fm.name}" incompatível com diretório "${dir}".` });
        }
        if (!fm.description || fm.description.length < 40 || fm.description.length > 400) {
          errors.push({ file: rel, rule: 'SKL-004', message: 'Descrição ausente ou fora de 40..400 caracteres.' });
        }
      }

      if (placeholders.some((ph) => content.includes(ph))) {
        errors.push({ file: rel, rule: 'SKL-009', message: 'Placeholder proibido encontrado na skill.' });
      }

      if (profile === 'template' && PERSONAL_PATH_RE.test(content)) {
        errors.push({ file: rel, rule: 'SKL-008', message: 'Caminho particular em skill distribuível.' });
      }

      // SKL-005: links internos Markdown
      const withoutFences = content.replace(/```[\s\S]*?```/g, '');
      const linkRe = /\[[^\]]*\]\(([^)]+)\)/g;
      let m;
      while ((m = linkRe.exec(withoutFences)) !== null) {
        const href = m[1].trim();
        if (!href || href.startsWith('http://') || href.startsWith('https://') || href.startsWith('#') || href.startsWith('mailto:')) continue;
        const clean = href.split('#')[0].split('?')[0];
        if (!clean) continue;
        const resolved = path.resolve(dirAbs, clean);
        if (!fs.existsSync(resolved)) {
          errors.push({ file: rel, rule: 'SKL-005', message: `Referência inexistente: ${href}` });
        }
      }

      // SKL-006: scripts explicitamente referenciados (`scripts/...` ou `bin/...`)
      const scriptRefs = [...content.matchAll(/\b(?:scripts|bin)\/[a-zA-Z0-9._/-]+\.(?:mjs|js|sh)\b/g)].map((x) => x[0]);
      for (const sRef of new Set(scriptRefs)) {
        if (!fs.existsSync(path.join(root, sRef))) {
          errors.push({ file: rel, rule: 'SKL-006', message: `Script referenciado inexistente: ${sRef}` });
        }
      }

      if (profile === 'operational' && !/entrada|input|par[âa]metro|pr[ée]-condi/i.test(content)) {
        warnings.push({ file: rel, rule: 'SKL-010', message: 'Skill operacional sem seção explícita de entradas ou pré-condições.' });
      }
      if (profile === 'operational' && !/conclus[ãa]o|verifica|crit[ée]rio|resultado|sa[íi]da/i.test(content)) {
        warnings.push({ file: rel, rule: 'SKL-012', message: 'Skill operacional sem critério explícito de conclusão ou saída.' });
      }
      if (/(?:rm\s+-rf|force|--apply|delet|remov)/i.test(content) && !/restri[çc]|confirma|nunca|proibido|segur/i.test(content)) {
        warnings.push({ file: rel, rule: 'SKL-014', message: 'Operação sensível mencionada sem declaração de restrição.' });
      }

      if (errors.length === beforeErrCount) {
        validSkills += 1;
      }
    }
  }

  if (totalSkills === 0) {
    return {
      gateId: 'QG-SKILL',
      status: 'NOT_APPLICABLE',
      ok: true,
      target: root,
      errors: [],
      warnings: [],
      coverage: { totalSkills: 0, validSkills: 0, profileCounts },
    };
  }

  return buildValidationReport({
    gateId: 'QG-SKILL',
    target: root,
    errors,
    warnings,
    coverage: {
      totalSkills,
      validSkills,
      skillCoverageRatio: Number((validSkills / totalSkills).toFixed(4)),
      profileCounts,
    },
    extra: {
      behavioralEvaluation: {
        status: 'NOT_RUN',
        note: 'Aprovação estrutural não comprova eficácia comportamental; cenários LLM devem registrar provedor, modelo e versão.',
      },
    },
  });
}
