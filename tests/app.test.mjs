// Serves dist/ under /blip-7/ like GitHub Pages and checks the installable app.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { chromium } from 'playwright';

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.webmanifest': 'application/manifest+json', '.png': 'image/png' };
let browser, server, base;

before(async () => {
  execFileSync('node', ['scripts/build.mjs']);
  server = createServer(async (req, res) => {
    const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (!path.startsWith('/blip-7/')) { res.writeHead(404).end(); return; }
    let file = normalize(join('dist', path.slice('/blip-7/'.length) || 'index.html'));
    if (!file.startsWith('dist')) { res.writeHead(403).end(); return; }
    try { res.writeHead(200, { 'content-type': TYPES[extname(file)] || 'application/octet-stream' }).end(await readFile(file)); }
    catch { res.writeHead(404).end(); }
  });
  await new Promise(r => server.listen(0, 'localhost', r));
  base = `http://localhost:${server.address().port}/blip-7/`;
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
});
after(async () => { await browser.close(); server.close(); });

test('Chrome sees the game as an installable app', async () => {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.goto(base);
  await page.evaluate(() => navigator.serviceWorker.ready);
  const cdp = await ctx.newCDPSession(page);
  const { installabilityErrors } = await cdp.send('Page.getInstallabilityErrors');
  // Test contexts are incognito, which Chrome never installs from; anything else is a real problem.
  assert.deepEqual(installabilityErrors.filter(e => e.errorId !== 'in-incognito'), []);
  const { url } = await cdp.send('Page.getAppManifest');
  assert.ok(url.endsWith('/blip-7/manifest.webmanifest'));
  await ctx.close();
});

test('the game loads offline once it has been opened', async () => {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(base);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload(); // now controlled by the service worker
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  await ctx.setOffline(true);
  await page.reload();
  assert.equal(await page.title(), 'Blip 7');
  await page.waitForFunction(() => !!window.__blip);
  await page.evaluate(() => window.__blip.newGame({ seed: 7, bots: 3 }));
  const s = await page.evaluate(() => window.__blip.state());
  assert.equal(s.players.length, 4, 'you and 3 bots');
  assert.ok(s.players.some(p => !p.bot), 'one human seat');
  assert.deepEqual(errors, []);
  await ctx.close();
});
