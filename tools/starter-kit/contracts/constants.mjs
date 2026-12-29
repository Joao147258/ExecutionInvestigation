/**
 * @fileoverview Constantes e metadados canônicos da feature `tools/starter-kit/`.
 */

/** Nome do manifesto local gravado no projeto consumidor. */
export const LOCAL_MANIFEST_NAME = '.dev-base-manifest.json';

/** Nome do arquivo de configuração local do Starter Kit no consumidor. */
export const DEV_BASE_CONFIG_NAME = 'dev-base.config.json';

/** Versão de schema do `distribution-manifest.json`. */
export const DISTRIBUTION_MANIFEST_SCHEMA_VERSION = '2.0';

/** Versão padrão do núcleo distribuído quando não especificada pelo chamador. */
export const DEFAULT_CORE_VERSION = '0.3.0-native';

/** Conjunto de módulos válidos para instalação composável do Starter Kit. */
export const VALID_MODULES = new Set(['base', 'fma', 'containers', 'sandbox', 'validation', 'execution-history']);

/** Dependências automáticas entre módulos do Starter Kit. */
export const MODULE_DEPENDENCIES = {
  fma: ['validation'],
  sandbox: ['validation'],
  'execution-history': ['validation'],
};

/** Arquivos legados de exemplo que não devem ser copiados diretamente na instalação modular padrão. */
export const LEGACY_EXAMPLE_SKIP = new Set([
  'SETUP.md',
  'execution-history.config.example.json',
  '.agents/hooks.example.json',
]);
