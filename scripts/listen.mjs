// Builds the game and opens it in the browser, with the licensed sounds when this PC has them: `npm run listen`.
// `npm run listen -- kenney` plays the public CC0 set, to compare. Stop with Ctrl+C.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { execFileSync, spawn } from 'node:child_process';

const kenney = process.argv.includes('kenney'), port = kenney ? 8078 : 8077;
execFileSync('node', ['scripts/build.mjs'], { stdio: 'inherit', env: { ...process.env, ...(kenney ? { SOUNDS: 'kenney' } : {}) } });
const page = await readFile('dist/index.html'), icon = await readFile('dist/icons/icon-192.png'), manifest = await readFile('dist/manifest.webmanifest');
createServer((q, r) => {
  const p = new URL(q.url, 'http://x').pathname;
  if (p === '/' || p === '/index.html') r.writeHead(200, { 'content-type': 'text/html' }).end(page);
  else if (p.startsWith('/icons/')) r.writeHead(200, { 'content-type': 'image/png' }).end(icon);
  else if (p === '/manifest.webmanifest') r.writeHead(200, { 'content-type': 'application/manifest+json' }).end(manifest);
  else r.writeHead(404).end();
}).listen(port, '127.0.0.1', () => {
  const url = `http://127.0.0.1:${port}/`;
  console.log(`Blip 7 with ${kenney ? 'the Kenney' : 'the build\'s'} sounds: ${url}`);
  if (process.platform === 'win32' && !process.argv.includes('--no-open')) spawn('explorer.exe', [url], { detached: true, stdio: 'ignore' }).unref();
});
