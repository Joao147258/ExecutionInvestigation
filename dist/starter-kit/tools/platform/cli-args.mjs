/**
 * @fileoverview Utilitários determinísticos para parsing de argumentos CLI.
 */

/**
 * Retorna todos os valores passados para uma flag repetível (`--flag val1 --flag val2`).
 *
 * @param {string[]} args
 * @param {string} flag
 * @returns {string[]}
 */
export function getArgValues(args, flag) {
  const out = [];
  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === flag && args[i + 1] && !args[i + 1].startsWith('--')) {
      out.push(args[i + 1]);
    }
  }
  return out;
}

/**
 * Retorna o primeiro valor passado para `--flag <valor>`, ou `null`.
 *
 * @param {string[]} args
 * @param {string} flag
 * @returns {string|null}
 */
export function getArgValue(args, flag) {
  const vals = getArgValues(args, flag);
  return vals.length > 0 ? vals[0] : null;
}
