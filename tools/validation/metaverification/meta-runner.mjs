/**
 * @fileoverview Executor de metaverificação determinística (`QG-META`).
 *
 * Comprova que os validadores de documentação inline, skills e scripts efetivamente
 * aprovam exemplos válidos e reprovam mutações sintéticas com violações controladas
 * em diretórios temporários descartáveis.
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildValidationReport } from '../contracts/policy.mjs';
import { validateInlineDocumentation } from '../documentation/inline-validator.mjs';
import { validateScripts } from '../scripts/script-validator.mjs';
import { validateSkills } from '../skills/skill-validator.mjs';
import { validateWorkflows } from '../workflows/workflow-validator.mjs';

function makeCase(id, fn) {
  try {
    const res = fn();
    return { id, passed: Boolean(res.ok), detail: res.detail || null };
  } catch (err) {
    return { id, passed: false, detail: err instanceof Error ? err.message : String(err) };
  }
}

/**
 * Executa a suíte de metaverificação criando fixtures sintéticas em diretório temporário
 * para provar que cada regra crítica detecta violações reais.
 *
 * @returns {object} Relatório do Quality Gate `QG-META` com total de mutações testadas e falhas.
 * @remarks Cria e remove diretórios temporários exclusivamente sob `os.tmpdir()`.
 */
export function runMetaverification() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ie-meta-'));
  try {
    const cases = [];

    // 1. Inline validator: válido vs DOC-002 vs DOC-004 vs DOC-009
    const inlineDir = path.join(tmp, 'inline');
    fs.mkdirSync(inlineDir, { recursive: true });
    fs.writeFileSync(
      path.join(inlineDir, 'valid.mjs'),
      `/**\n * @fileoverview Módulo válido para metaverificação.\n */\n\n/**\n * Soma dois números.\n *\n * @param {number} a Primeiro valor.\n * @param {number} b Segundo valor.\n * @returns {number} Resultado.\n */\nexport function add(a, b) { return a + b; }\n`,
    );
    fs.writeFileSync(
      path.join(inlineDir, 'missing-doc.mjs'),
      `/** @fileoverview Módulo com export sem JSDoc. */\nexport function nope(x) { return x; }\n`,
    );
    fs.writeFileSync(
      path.join(inlineDir, 'bad-param.mjs'),
      `/** @fileoverview Módulo com param inválido. */\n/**\n * Soma valor.\n * @param {number} ghost Inexistente.\n * @returns {number} Valor.\n */\nexport function calc(real) { return real; }\n`,
    );
    fs.writeFileSync(
      path.join(inlineDir, 'placeholder.mjs'),
      `/** @fileoverview Módulo com placeholder. */\n/**\n * TODO completar.\n * @returns {number} Valor.\n */\nexport function pending() { return 1; }\n`,
    );

    cases.push(makeCase('META-INLINE-VALID', () => {
      const r = validateInlineDocumentation({ target: inlineDir, strict: true, files: ['valid.mjs'] });
      return { ok: r.ok, detail: `errors=${r.errors.length}` };
    }));
    cases.push(makeCase('META-INLINE-DOC-002', () => {
      const r = validateInlineDocumentation({ target: inlineDir, strict: true, files: ['missing-doc.mjs'] });
      return { ok: !r.ok && r.errors.some((e) => e.rule === 'DOC-002') };
    }));
    cases.push(makeCase('META-INLINE-DOC-004', () => {
      const r = validateInlineDocumentation({ target: inlineDir, strict: true, files: ['bad-param.mjs'] });
      return { ok: !r.ok && r.errors.some((e) => e.rule === 'DOC-004') };
    }));
    cases.push(makeCase('META-INLINE-DOC-009', () => {
      const r = validateInlineDocumentation({ target: inlineDir, strict: true, files: ['placeholder.mjs'] });
      return { ok: !r.ok && r.errors.some((e) => e.rule === 'DOC-009') };
    }));

    // 2. Skill validator: válida vs SKL-005 vs SKL-008 vs SKL-009
    const skillBase = path.join(tmp, 'skills');
    const validSkillDir = path.join(skillBase, 'templates/starter-kit/skills/valid-skill');
    const brokenSkillDir = path.join(skillBase, 'templates/starter-kit/skills/broken-skill');
    fs.mkdirSync(validSkillDir, { recursive: true });
    fs.mkdirSync(brokenSkillDir, { recursive: true });
    fs.writeFileSync(
      path.join(validSkillDir, 'SKILL.md'),
      `---\nname: valid-skill\ndescription: Skill válida para testes determinísticos de integridade estrutural e contratos.\n---\n# Valid\nEntrada: parâmetro target. Critério de conclusão: PASS.\n`,
    );
    const syntheticHome = ['/', 'home', '/', 'alice'].join('');
    fs.writeFileSync(
      path.join(brokenSkillDir, 'SKILL.md'),
      `---\nname: broken-skill\ndescription: Skill inválida com link quebrado, caminho pessoal e placeholder.\n---\nVeja [doc](inexistente.md) em ${syntheticHome}/repo e TODO.\n`,
    );

    cases.push(makeCase('META-SKILL-VALID', () => {
      const r = validateSkills({ target: skillBase, skillRoots: ['templates/starter-kit/skills'] });
      const validErrors = r.errors.filter((e) => e.file.includes('valid-skill'));
      return { ok: validErrors.length === 0 };
    }));
    cases.push(makeCase('META-SKILL-VIOLATIONS', () => {
      const r = validateSkills({ target: skillBase, skillRoots: ['templates/starter-kit/skills'] });
      const rules = new Set(r.errors.map((e) => e.rule));
      return { ok: rules.has('SKL-005') && rules.has('SKL-008') && rules.has('SKL-009') };
    }));

    // 3. Script validator: válido vs SCR-002 vs SCR-005
    const scriptDir = path.join(tmp, 'scripts');
    fs.mkdirSync(scriptDir, { recursive: true });
    fs.writeFileSync(
      path.join(scriptDir, 'ok.mjs'),
      `/** @fileoverview Script válido. */\nprocess.exitCode = 0;\n`,
    );
    fs.writeFileSync(
      path.join(scriptDir, 'bad-syntax.mjs'),
      `/** @fileoverview Erro de sintaxe. */\nexport function broken( { }\n`,
    );
    fs.writeFileSync(
      path.join(scriptDir, 'hardcoded.sh'),
      `#!/bin/sh\n# Script com caminho pessoal.\nset -eu\necho "${syntheticHome}/secret"\n`,
    );

    cases.push(makeCase('META-SCRIPT-VALID', () => {
      const r = validateScripts({ target: tmp, strict: true, files: ['scripts/ok.mjs'] });
      return { ok: r.ok };
    }));
    cases.push(makeCase('META-SCRIPT-SCR-002', () => {
      const r = validateScripts({ target: tmp, strict: true, files: ['scripts/bad-syntax.mjs'] });
      return { ok: !r.ok && r.errors.some((e) => e.rule === 'SCR-002') };
    }));
    cases.push(makeCase('META-SCRIPT-SCR-005', () => {
      const r = validateScripts({ target: tmp, strict: true, files: ['scripts/hardcoded.sh'] });
      return { ok: !r.ok && r.errors.some((e) => e.rule === 'SCR-005') };
    }));

    // 4. Workflow validator (QG-CI): válido vs caminhos locais vs inseguro
    const ciValidDir = path.join(tmp, 'ci-valid', '.github', 'workflows');
    const ciLocalDir = path.join(tmp, 'ci-local', '.github', 'workflows');
    const ciUnsafeDir = path.join(tmp, 'ci-unsafe', '.github', 'workflows');
    fs.mkdirSync(ciValidDir, { recursive: true });
    fs.mkdirSync(ciLocalDir, { recursive: true });
    fs.mkdirSync(ciUnsafeDir, { recursive: true });

    fs.writeFileSync(
      path.join(ciValidDir, 'ci.yml'),
      [
        'name: CI',
        'on: [push]',
        'permissions:',
        '  contents: read',
        'jobs:',
        '  verify:',
        '    runs-on: ubuntu-latest',
        '    timeout-minutes: 15',
        '    steps:',
        '      - uses: actions/checkout@11bd71901bbe5b1630ceea73d27597364c9af683',
        '      - run: node scripts/verify-all.mjs --target . --profile full',
      ].join('\n'),
    );

    const syntheticPriv = ['~', '/.ambiente'].join('');
    fs.writeFileSync(
      path.join(ciLocalDir, 'ci.yml'),
      [
        'name: CI Local',
        'on: [push]',
        'permissions:',
        '  contents: read',
        'jobs:',
        '  verify:',
        '    runs-on: ubuntu-latest',
        '    timeout-minutes: 10',
        '    steps:',
        '      - uses: actions/checkout@11bd71901bbe5b1630ceea73d27597364c9af683',
        `      - run: ls ${syntheticHome}/repo ${syntheticPriv}/cfg`,
      ].join('\n'),
    );

    fs.writeFileSync(
      path.join(ciUnsafeDir, 'ci.yml'),
      [
        'name: CI Unsafe',
        'on: [issues]',
        'jobs:',
        '  verify:',
        '    runs-on: self-hosted',
        '    steps:',
        '      - uses: actions/checkout@v4',
        '      - run: echo "${{ github.event.issue.title }}"',
      ].join('\n'),
    );

    cases.push(makeCase('META-CI-VALID', () => {
      const r = validateWorkflows({ target: path.join(tmp, 'ci-valid') });
      return { ok: r.ok && r.status === 'PASS' };
    }));
    cases.push(makeCase('META-CI-LOCAL-PATH', () => {
      const r = validateWorkflows({ target: path.join(tmp, 'ci-local') });
      const rules = new Set(r.errors.map((e) => e.rule));
      return { ok: !r.ok && rules.has('CI-001') && rules.has('CI-002') };
    }));
    cases.push(makeCase('META-CI-UNSAFE', () => {
      const r = validateWorkflows({ target: path.join(tmp, 'ci-unsafe') });
      const rules = new Set(r.errors.map((e) => e.rule));
      return {
        ok: !r.ok
          && rules.has('CI-003')
          && rules.has('CI-004')
          && rules.has('CI-005')
          && rules.has('CI-006')
          && rules.has('CI-007'),
      };
    }));

    const failedCases = cases.filter((c) => !c.passed);
    return buildValidationReport({
      gateId: 'QG-META',
      target: tmp,
      errors: failedCases.map((c) => ({ rule: c.id, message: c.detail || 'Metaverificação falhou.' })),
      coverage: {
        totalMutations: cases.length,
        passedMutations: cases.length - failedCases.length,
        failedMutations: failedCases.length,
      },
      extra: { cases },
    });
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}
