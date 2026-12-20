/**
 * @fileoverview Fachada pública do adaptador Antigravity CLI para o Bootstrap.
 *
 * Responsabilidade:
 * Isolar todas as particularidades de formato, descoberta e leitura do Antigravity CLI
 * atrás de uma interface coesa consumida pelo pipeline e pela recuperação.
 *
 * @see ./discovery.mjs
 * @see ./reader.mjs
 * @see ./parser.mjs
 */

export {
  discoverProjectConversations,
  inspectSessionSourcesMetadata,
  resolveSessionDirs,
} from './discovery.mjs';
export {
  hasTurnResponseFlushed,
  parseJsonlBuffer,
  waitForTurnFlush,
} from './parser.mjs';
export {
  readComplementaryStepOutput,
  readSessionSources,
} from './reader.mjs';
