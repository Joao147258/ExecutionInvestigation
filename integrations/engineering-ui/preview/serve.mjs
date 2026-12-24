#!/usr/bin/env node
/**
 * @fileoverview Servidor HTTP estático mínimo para pré-visualização da Engineering UI
 * e depuração via `docker extension dev ui-source` (`127.0.0.1`).
 *
 * Confinado estritamente ao diretório `integrations/` sem dependências externas.
 */

import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const INTEGRATIONS_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.json': 'application/json; charset=utf-8',
};

/**
 * Resolve com segurança um caminho HTTP dentro de `INTEGRATIONS_ROOT`.
 *
 * @param {string} urlPath
 * @returns {string|null}
 */
export function resolvePreviewFile(urlPath) {
  const clean = String(urlPath || '/').split('?')[0];
  const target = clean === '/' ? 'engineering-ui/preview/index.html' : clean.replace(/^\/+/, '');
  const resolved = path.resolve(INTEGRATIONS_ROOT, target);
  const rel = path.relative(INTEGRATIONS_ROOT, resolved);
  if (rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) {
    return null;
  }
  return resolved;
}

export function createPreviewServer() {
  return http.createServer((req, res) => {
    const filePath = resolvePreviewFile(req.url || '/');
    if (!filePath || !fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('NOT_FOUND');
      return;
    }
    const ext = path.extname(filePath);
    res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
    fs.createReadStream(filePath).pipe(res);
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.EUI_PREVIEW_PORT || 4173);
  const server = createPreviewServer();
  server.listen(port, '127.0.0.1', () => {
    process.stdout.write(`Engineering UI Preview rodando em http://127.0.0.1:${port}/engineering-ui/preview/index.html\n`);
  });
}
