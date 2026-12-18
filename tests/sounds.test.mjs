// Checks the sound effects embedded in index.html (Kenney CC0, built by scripts/sounds.mjs): the keys,
// that every one decodes in Chromium at a sensible length, and that the game wires each one up.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { chromium } from 'playwright';
import { serve } from './serve.mjs';

const html = readFileSync('index.html', 'utf8');
const block = html.match(/const SND=\{([\s\S]*?)\r?\n\};/);
const SND = Object.fromEntries([...(block?.[1] ?? '').matchAll(/(\w+):'([A-Za-z0-9+/=]+)'/g)].map(m => [m[1], m[2]]));
const group = k => k.replace(/_\d+$/, ''); // place_2 is a take of place
const GROUPS = [...new Set(Object.keys(SND).map(group))].sort();
const SVOL = Object.fromEntries([...html.match(/const SVOL=\{([^}]*)\}/)[1].matchAll(/(\w+):(\.?\d[\d.]*)/g)].map(m => [m[1], +m[2]]));
const USED = [...new Set([...html.matchAll(/smp\('(\w+)'/g)].map(m => m[1]))].sort();

let browser, site;
before(async () => { browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH }); site = await serve(); });
after(async () => { await browser.close(); site.close(); });

test('every sound is embedded, with several takes of the card being laid down', () => {
  assert.deepEqual(GROUPS, ['action', 'blip7', 'bust', 'chip', 'deal', 'freeze', 'fresh', 'life', 'lose', 'no', 'payout',
    'place', 'press', 'shuffle', 'snap', 'start', 'stay', 'tick', 'tip', 'triple', 'turn', 'ui', 'win']);
  assert.ok(Object.keys(SND).filter(k => group(k) === 'place').length >= 3, 'place needs 3 takes');
});

test('the embedded sounds are the ones scripts/sounds.mjs builds, all from CC0 Kenney packs', () => {
  const src = readFileSync('scripts/sounds.mjs', 'utf8');
  const sources = src.match(/export const SOURCES = \{([\s\S]*?)\};/)[1];
  assert.deepEqual([...sources.matchAll(/(\w+): \[/g)].map(m => m[1]).sort(), Object.keys(SND).sort());
  assert.match(src, /'D:\/sound-mcp\/sounds\/kenney'/, 'only the Kenney (CC0) folder of the library');
});

test('every sound the code plays exists and has a volume, and no embedded sound goes unplayed', () => {
  for (const k of USED) {
    assert.ok(GROUPS.includes(k), `smp('${k}') has no sound`);
    assert.ok(SVOL[k] > 0 && SVOL[k] <= 1, `smp('${k}') has no volume`);
  }
  assert.deepEqual(GROUPS.filter(k => !USED.includes(k)), [], 'embedded but never played');
  assert.deepEqual(Object.keys(SVOL).filter(k => !GROUPS.includes(k)), [], 'a volume for a sound that is not there');
});

test('every sound decodes in Chromium and is a short effect (0.03 s to 3.5 s)', async () => {
  const page = await browser.newPage();
  const res = await page.evaluate(async snd => {
    const C = new OfflineAudioContext(1, 44100, 44100), out = {};
    for (const [k, b64] of Object.entries(snd)) {
      try { out[k] = (await C.decodeAudioData(Uint8Array.from(atob(b64), c => c.charCodeAt(0)).buffer)).duration; }
      catch (e) { out[k] = String(e); }
    }
    return out;
  }, SND);
  await page.close();
  for (const [k, d] of Object.entries(res)) assert.ok(typeof d === 'number' && d > 0.03 && d < 3.5, `${k}: ${d}`);
  assert.equal(Object.keys(res).length, Object.keys(SND).length);
});

test('every game event the screen animates has a sound effect, and no synth stands in', () => {
  const sfx = html.match(/const sfx=\{([\s\S]*?)\n\};/)[1];
  for (const k of ['card', 'bust', 'freeze', 'triple', 'life', 'blip7', 'win', 'lose', 'stay', 'shuffle', 'deal', 'payout', 'turn', 'tip'])
    assert.match(sfx, new RegExp(`\\b${k}\\(`), `sfx.${k} is missing`);
  assert.doesNotMatch(sfx, /\b(tone|noise)\(/, 'sound effects are samples; the synth is for the music');
  for (const m of html.matchAll(/sfx\.(\w+)\(/g)) assert.match(sfx, new RegExp(`\\b${m[1]}\\(`), `sfx.${m[1]} is not defined`);
});

test('in game, all sounds decode and a Hit plays card samples', async () => {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.addInitScript(() => {
    window.BLIP7_SEED = 3;
    localStorage.setItem('blip7-v1', JSON.stringify({ prefs: { speed: 'fast' }, seen: Object.fromEntries(['num', 'mod', 'x2', 'halt', 'triple', 'life', 'target', 'bust', 'lifeUsed', 'stay', 'blip7', 'reshuffle', 'round', 'must'].map(k => [k, 1])) }));
    window.__snd = { decoded: 0, played: 0 };
    const samples = new WeakSet(); // decoded effects, not the music's noise buffer
    const dec = BaseAudioContext.prototype.decodeAudioData;
    BaseAudioContext.prototype.decodeAudioData = function (b, ok, bad) {
      return dec.call(this, b, d => { window.__snd.decoded++; samples.add(d); ok?.(d); }, bad);
    };
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (...a) { if (samples.has(this.buffer)) window.__snd.played++; return start.apply(this, a); };
  });
  await page.goto(site.url);
  await page.click('#playBtn');
  await page.waitForFunction(n => window.__snd.decoded === n, Object.keys(SND).length, { timeout: 15000 });
  await page.waitForFunction(() => { const b = window.__blip, s = b.state(); return !b.busy && s.pending.type === 'turn' && s.pending.player === 0; }, null, { timeout: 30000 });
  const before = await page.evaluate(() => window.__snd.played);
  await page.click('#hitBtn');
  await page.waitForFunction(n => window.__snd.played >= n + 2, before, { timeout: 5000 }); // the button and the card
  assert.deepEqual(errors, []);
  await ctx.close();
});
