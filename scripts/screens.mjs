// Takes the README screenshots in docs/ (the Screenshots workflow runs it and pushes the result
// to the screenshots branch): a game part way through on a desktop, a phone held upright and a
// phone held sideways, plus the title screen. Needs Playwright's Chromium.
//   npm run screens
import { chromium } from 'playwright';
import { mkdir } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

const URL = pathToFileURL(resolve('index.html')).href;
const SHOTS = [
  { file: 'desktop.jpg', width: 1280, height: 800, scale: 1, layout: 'turtle', seed: 12, pairs: 14 },
  { file: 'phone-portrait.jpg', width: 390, height: 844, scale: 2, layout: 'tower', seed: 4, pairs: 10 },
  { file: 'phone-landscape.jpg', width: 844, height: 390, scale: 2, layout: 'turtle', seed: 8, pairs: 18 },
  { file: 'title.jpg', width: 390, height: 844, scale: 2, layout: 'tower', seed: 4, title: true },
];

await mkdir('docs', { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
for (const s of SHOTS) {
  const mobile = s.width < 1000;
  const ctx = await browser.newContext({ viewport: { width: s.width, height: s.height }, deviceScaleFactor: s.scale, hasTouch: mobile, isMobile: mobile });
  const page = await ctx.newPage();
  await page.addInitScript(([seed, layout]) => {
    window.BAHJONG_SEED = seed;
    if (!sessionStorage.seeded) { localStorage.setItem('bahjong-v1', JSON.stringify({ S: null, prefs: { layout, mv: 80, sv: 80 } })); sessionStorage.seeded = 1; }
  }, [s.seed, s.layout]);
  await page.goto(URL);
  await page.evaluate(() => document.fonts.ready);
  if (!s.title) {
    await page.click('#playBtn');
    await page.waitForFunction(() => window.__bahjong.S && !window.__bahjong.busy);
    const path = await page.evaluate(() => { const b = window.__bahjong; return b.B.solve(b.geo, b.S.faces, b.S.gone, { ms: 5000 }).path; });
    const tap = async i => {
      const p = await page.evaluate(i => { const r = document.querySelector(`.tile[data-i="${i}"]`).getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }, i);
      await page.mouse.click(p.x, p.y);
    };
    for (const [a, b] of path.slice(0, s.pairs)) { await tap(a); await tap(b); await page.waitForTimeout(120); }
    // one tile picked up, ready for its partner
    const [next] = path[s.pairs];
    await tap(next);
    await page.waitForTimeout(1300);
  } else {
    await page.waitForTimeout(1500);
  }
  await page.screenshot({ path: `docs/${s.file}`, type: 'jpeg', quality: 86 });
  console.log(`docs/${s.file}`);
  await ctx.close();
}
await browser.close();
