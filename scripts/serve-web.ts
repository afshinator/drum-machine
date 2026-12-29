import { createReadStream, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, resolve } from 'node:path';
import { normalizeBasePath } from '../src/config/basePath.ts';
import { resolveStaticRequest } from '../src/config/servePath.ts';

const distDir = resolve(process.env.DIST_DIR ?? 'dist');
const basePath = normalizeBasePath(process.env.EXPO_BASE_PATH);
const port = Number(process.env.PORT ?? '4173');

const mimeTypes: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.ttf': 'font/ttf',
  '.woff2': 'font/woff2',
};

createServer((request, response) => {
  const pathname = new URL(request.url ?? '/', `http://127.0.0.1:${port}`).pathname;
  const filePath = resolveStaticRequest(pathname, basePath, distDir);
  if (filePath === null) {
    response.writeHead(404).end('Not found');
    return;
  }
  try {
    const stat = statSync(filePath);
    if (!stat.isFile()) throw new Error('not a file');
    response.writeHead(200, {
      'content-type': mimeTypes[extname(filePath)] ?? 'application/octet-stream',
    });
    createReadStream(filePath).pipe(response);
  } catch {
    response.writeHead(404).end('Not found');
  }
}).listen(port, '127.0.0.1', () => {
  console.log(`serving ${distDir} at http://127.0.0.1:${port}${basePath}`);
});
