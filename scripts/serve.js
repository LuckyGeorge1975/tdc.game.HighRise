import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname } from 'node:path';

const port = Number(process.env.PORT ?? 3000);
const prefix = process.env.BASE_PATH ?? '/';
const root = new URL(process.argv.includes('--dist') ? '../dist/' : '../game/', import.meta.url);
const types = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.png': 'image/png' };
createServer(async (req, res) => {
  const path = new URL(req.url, 'http://localhost').pathname;
  const file = path.slice(prefix.length) || 'index.html';
  const type = types[extname(file)];
  if (path.startsWith(prefix) && /^[\w-]+(?:\/[\w-]+)*\.[a-z]+$/.test(file) && type) {
    try {
      const body = await readFile(new URL(file, root));
      res.writeHead(200, { 'Content-Type': type.startsWith('text/') ? type + '; charset=utf-8' : type }).end(body);
      return;
    } catch (error) {
      if (error.code !== 'ENOENT') {
        res.writeHead(500).end();
        return;
      }
    }
  }
  res.writeHead(404).end();
}).listen(port, process.env.HOST ?? '0.0.0.0', () => console.log(`HighRise läuft auf Port ${port} (${prefix}).`));
