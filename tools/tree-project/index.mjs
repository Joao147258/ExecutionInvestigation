/**
 * @fileoverview Interface pública da feature FMA `tools/tree-project/`.
 */

export { classifyResource } from './classification/classifier.mjs';
export {
  CLASSIFICATION_ORIGINS,
  DISCOVERY_MODES,
  NODE_TYPES,
  RESOURCE_CLASSIFICATIONS,
  TREE_COLLECTOR_VERSION,
  TREE_SCHEMA_VERSION,
  validateTreeOptions,
} from './contracts/model.mjs';
export {
  createExclusionMatcher,
  DEFAULT_EXCLUDED_DIRS,
  PRIVATE_EXCLUDED_DIRS,
  PRIVATE_EXCLUDED_FILES,
} from './discovery/exclusions.mjs';
export { scanProjectTree } from './discovery/scanner.mjs';
export { formatTreeJson, formatTreeMarkdown, formatTreeText } from './exporters/formatters.mjs';
