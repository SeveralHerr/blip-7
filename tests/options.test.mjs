// The Options panel: music and sound volume (saved between visits), bot speed, the coach switch,
// resetting the first-time tips, How to play and starting a new game.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { chromium } from 'playwright';

const URL = pathToFileURL(resolve('index.html')).href;
const KEY = 'blip7-v1';
let browser;

before(async () => { browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH, args: ['--autoplay-policy=no-user-gesture-required'] }); });
after(async () => { await browser.close(); });

// The game's first three gain nodes are the master, music and effects levels.
const spyGains = () => {
  const orig = BaseAudioContext.prototype.createGain; window.__gains = [];
  BaseAudioContext.prototype.createGain = function () { const g = orig.call(this); if (window.__gains.length < 3) window.__gains.push(g); return g; };
};

async function open({ width = 390, height = 844, saved } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.addInitScript(spyGains);
  await page.addInitScript(() => { window.BLIP7_SEED = 3; });
  if (saved) await page.addInitScript(([k, v]) => { if (!sessionStorage.seeded) { localStorage.setItem(k, v); sessionStorage.seeded = 1; } }, [KEY, JSON.stringify(saved)]);
  await page.goto(URL);
  await page.click('#playBtn');
  await page.waitForTimeout(300);
  return { ctx, page, errors };
}
const prefs = page => page.evaluate(k => JSON.parse(localStorage.getItem(k)).prefs, KEY);
const gain = (page, i) => page.evaluate(i => window.__gains[i].gain.value, i);
const setSlider = (page, id, v) => page.evaluate(([id, v]) => {
  const r = document.getElementById(id); r.value = v;
  r.dispatchEvent(new Event('input', { bubbles: true })); r.dispatchEvent(new Event('change', { bubbles: true }));
}, [id, v]);
const text = (page, sel) => page.locator(sel).textContent();
const myTurn = page => page.waitForFunction(() => { const b = window.__blip, s = b.state(); return !b.busy && s.pending.type === 'turn' && s.pending.player === 0; }, null, { timeout: 20000 });

test('the Options button opens a panel with both volume sliders, speed and coach', async () => {
  const { ctx, page, errors } = await open();
  assert.equal(await text(page, '#optBtn'), 'Options');
  await page.click('#optBtn');
  assert.ok(await page.locator('#optOv').isVisible());
  assert.equal(await page.locator('#musVol').inputValue(), '80');
  assert.equal(await page.locator('#sfxVol').inputValue(), '80');
  assert.equal(await text(page, '#musVal'), '80');
  assert.match(await page.locator('#spdN').getAttribute('class'), /\bon\b/);
  assert.match(await page.locator('#coachOn').getAttribute('class'), /\bon\b/);
  await page.click('#optDone');
  assert.ok(await page.locator('#optOv').isHidden());
  // tapping outside the panel closes it too, and so does Escape
  await page.click('#optBtn');
  await page.mouse.click(5, 5);
  assert.ok(await page.locator('#optOv').isHidden());
  await page.click('#optBtn');
  await page.keyboard.press('Escape');
  assert.ok(await page.locator('#optOv').isHidden());
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('the music slider sets the music level, turns it off at 0 and is remembered', async () => {
  const { ctx, page, errors } = await open();
  await page.click('#optBtn');
  await setSlider(page, 'musVol', 0);
  assert.equal(await text(page, '#musVal'), 'Off');
  assert.equal((await prefs(page)).mv, 0);
  await page.waitForTimeout(400);
  assert.ok(await gain(page, 1) < 0.01, 'music is silent');
  await setSlider(page, 'musVol', 40);
  await page.waitForTimeout(600);
  assert.ok(Math.abs(await gain(page, 1) - 0.5 * (40 / 80) ** 2) < 0.02);
  await page.reload();
  await page.click('#contBtn'); // the title screen comes first after a reload
  await page.click('#optBtn');
  assert.equal(await page.locator('#musVol').inputValue(), '40');
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('the sound slider sets the effects level and is remembered', async () => {
  const { ctx, page, errors } = await open();
  await page.click('#optBtn');
  await setSlider(page, 'sfxVol', 100);
  assert.ok(Math.abs(await gain(page, 2) - 0.6 * (100 / 80) ** 2) < 0.01);
  await setSlider(page, 'sfxVol', 0);
  assert.equal(await gain(page, 2), 0);
  assert.equal((await prefs(page)).sv, 0);
  await page.reload();
  await page.click('#contBtn'); // the title screen comes first after a reload
  await page.click('#optBtn');
  assert.equal(await page.locator('#sfxVol').inputValue(), '0');
  assert.equal(await text(page, '#sfxVal'), 'Off');
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('bot speed Fast is saved and remembered', async () => {
  const { ctx, page, errors } = await open({ saved: { prefs: { speed: 'normal' } } });
  await page.click('#optBtn');
  await page.click('#spdF');
  assert.match(await page.locator('#spdF').getAttribute('class'), /\bon\b/);
  assert.equal((await prefs(page)).speed, 'fast');
  await page.click('#optDone');
  await page.reload();
  await page.click('#contBtn'); // the title screen comes first after a reload
  await page.click('#optBtn');
  assert.match(await page.locator('#spdF').getAttribute('class'), /\bon\b/);
  assert.doesNotMatch((await page.locator('#spdN').getAttribute('class')) ?? '', /\bon\b/);
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('the coach can be switched off and on, and the choice is remembered', async () => {
  const { ctx, page, errors } = await open({ saved: { prefs: { speed: 'fast' } } });
  await myTurn(page);
  assert.ok(await page.locator('#coach').isVisible());
  await page.click('#optBtn');
  await page.click('#coachOff');
  await page.click('#optDone');
  assert.ok(await page.locator('#coach').isHidden(), 'no coach line with the coach off');
  assert.equal((await prefs(page)).coach, false);
  await page.click('#optBtn');
  await page.click('#coachOn');
  await page.click('#optDone');
  assert.ok(await page.locator('#coach').isVisible(), 'the coach is back at once');
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('first-time tips show once, and Reset tips brings them back', async () => {
  const { ctx, page, errors } = await open({ saved: { prefs: { speed: 'fast' } } });
  await myTurn(page);
  const seen = await page.evaluate(() => window.__blip.seen);
  assert.ok(seen.num, 'the number-card tip was shown during the deal');
  assert.ok(await page.locator('#tip.on').count(), 'a tip is on screen');
  // a tap dismisses it
  await page.locator('#tip').tap();
  await page.click('#optBtn');
  await page.click('#resetTips');
  assert.match(await text(page, '#resetTips'), /reset/i);
  assert.deepEqual(await page.evaluate(() => window.__blip.seen), {});
  assert.deepEqual(JSON.parse(await page.evaluate(k => localStorage.getItem(k), KEY)).seen, {});
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('New game from Options asks first, then goes to the title', async () => {
  const { ctx, page, errors } = await open();
  await page.click('#optBtn');
  await page.click('#optNew');
  assert.ok(await page.locator('#askOv').isVisible());
  await page.click('#noBtn');
  assert.ok(await page.locator('#askOv').isHidden());
  assert.ok(await page.locator('#title').isHidden());
  await page.click('#optBtn');
  await page.click('#optNew');
  await page.click('#yesBtn');
  assert.ok(await page.locator('#title').isVisible());
  assert.ok(await page.locator('#contBtn').isVisible(), 'the old game can still be continued until a new one starts');
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('Options opens How to play', async () => {
  const { ctx, page, errors } = await open();
  await page.click('#optBtn');
  await page.click('#optHelp');
  assert.ok(await page.locator('#optOv').isHidden());
  assert.ok(await page.locator('#helpOv').isVisible());
  await page.click('#helpDone');
  assert.ok(await page.locator('#helpOv').isHidden());
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('a tampered volume in the save is ignored: sounds still play and nothing throws', async () => {
  const { ctx, page, errors } = await open({ saved: { prefs: { mv: 'x', sv: 1e9, speed: '<b>', coach: 'yes', bots: 7 } } });
  // the click on New game started the audio and played sounds at the default levels
  const p = await page.evaluate(() => window.__blip.prefs);
  assert.deepEqual([p.mv, p.sv, p.speed, p.coach], [80, 80, 'normal', true]);
  assert.ok(Number.isFinite(await gain(page, 1)) && Number.isFinite(await gain(page, 2)), 'music and effect levels are numbers');
  await myTurn(page);
  await page.click('#hitBtn');
  await page.waitForTimeout(400);
  assert.deepEqual(errors, []);
  await ctx.close();
});
