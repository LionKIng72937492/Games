import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const origin = '127.0.0.1';
const port = Number(process.env.TERRA_PORT || 8787);
const prefix = '/Games/';
const types = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png' };

createServer(async (request, response) => {
  try {
    const path = decodeURIComponent(new URL(request.url, 'http://' + origin).pathname);
    if (path === '/' || path === '/Games') {
      response.writeHead(302, { Location: prefix });
      response.end();
      return;
    }
    if (!path.startsWith(prefix) || path.split('/').some(part => part.startsWith('.')) || path.includes('\\')) {
      response.writeHead(404).end();
      return;
    }
    const relative = path.slice(prefix.length) + (path.endsWith('/') ? 'index.html' : '');
    const filename = resolve(root, relative);
    if (!filename.startsWith(resolve(root) + sep)) { response.writeHead(404).end(); return; }
    const details = await stat(filename);
    if (!details.isFile()) { response.writeHead(404).end(); return; }
    response.writeHead(200, { 'Content-Type': types[extname(filename)] || 'text/plain', 'Cache-Control': 'no-store', 'Content-Length': details.size });
    if (request.method === 'HEAD') response.end();
    else createReadStream(filename).pipe(response);
  } catch {
    response.writeHead(404).end();
  }
}).listen(port, origin, () => console.log('Terra Ascend preview at http://' + origin + ':' + port + prefix));
