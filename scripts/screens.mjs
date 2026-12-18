// Takes the README screenshots in docs/ (the Screenshots workflow runs it and pushes the result
// to the screenshots branch): a round part way through on a desktop, a phone held upright and a
// phone held sideways, plus the title screen. Needs Playwright's Chromium.
//   npm run screens
// Drives the game through its test hooks: window.__blip.newGame({seed, bots}), .state(),
// .act(action) and .fastForward(n) (bots play n steps instantly).
import { chromium } from 'playwright';
import { mkdir } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

const URL = pathToFileURL(resolve('index.html')).href;
const SHOTS = [
  { file: 'desktop.jpg', width: 1280, height: 800, scale: 1, seed: 12, bots: 3, steps: 9 },
  { file: 'phone-portrait.jpg', width: 390, height: 844, scale: 2, seed: 4, bots: 3, steps: 7 },
  { file: 'phone-landscape.jpg', width: 844, height: 390, scale: 2, seed: 8, bots: 2, steps: 6 },
  { file: 'title.jpg', width: 390, height: 844, scale: 2, title: true },
];

await mkdir('docs', { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
for (const s of SHOTS) {
  const mobile = s.width < 1000;
  const ctx = await browser.newContext({ viewport: { width: s.width, height: s.height }, deviceScaleFactor: s.scale, hasTouch: mobile, isMobile: mobile });
  const page = await ctx.newPage();
  await page.goto(URL);
  await page.evaluate(() => document.fonts.ready);
  await page.waitForFunction(() => !!window.__blip);
  if (s.title) {
    await page.waitForSelector('#title', { state: 'visible' });
    await page.waitForTimeout(1500);
  } else {
    await page.evaluate(({ seed, bots }) => window.__blip.newGame({ seed, bots }), s);
    // Play a few steps: the human hits while the bots move, so the shot lands on the human's turn
    // with cards on the table.
    for (let i = 0; i < s.steps; i++) {
      const p = await page.evaluate(() => { const st = window.__blip.state(); return window.Blip7 ? window.Blip7.pending(st) : st.pending; });
      if (!p || p.type === 'nextRound' || p.type === 'gameOver') break;
      const human = await page.evaluate(pl => !window.__blip.state().players[pl].bot, p.player);
      if (!human) await page.evaluate(() => window.__blip.fastForward(1));
      else if (p.type === 'target') await page.evaluate(t => window.__blip.act({ type: 'target', target: t }), p.options.at(-1));
      else await page.evaluate(() => window.__blip.act({ type: 'hit' }));
      await page.waitForTimeout(150);
    }
    await page.waitForTimeout(1300);
  }
  await page.screenshot({ path: `docs/${s.file}`, type: 'jpeg', quality: 86 });
  console.log(`docs/${s.file}`);
  await ctx.close();
}
await browser.close();
