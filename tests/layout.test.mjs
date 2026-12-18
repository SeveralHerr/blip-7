// The table fits every screen: phones upright and sideways, tablets and desktops, with 2 or 3 bots and
// full hands. Seats never overlap, every card stays inside its seat, and the buttons are big enough
// to tap. Phone landscape puts the score boxes and buttons in columns beside the table.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { chromium } from 'playwright';
import '../engine.js';

const B = globalThis.Blip7;
const URL = pathToFileURL(resolve('index.html')).href;
let browser;

before(async () => { browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH }); });
after(async () => { await browser.close(); });

const PORTRAIT = [[360, 640], [390, 844], [430, 932]];
const LANDSCAPE = [[667, 375], [844, 390], [932, 430]];
const BIG = [[1280, 800], [768, 1024], [1024, 768], [1920, 1080]];
// Every seat gets a busy hand: you hold 6 numbers and 3 bonus cards, the bots 6 numbers and some bonus cards.
const FULL = ['n12a', 'n11a', 'n10a', 'n9a',  'n8a', 'n7a', 'n6a', 'n5a',  'n4a', 'n3a', 'n12b', 'n11b',
  'n2a', 'n10b', 'n9b', 'n8b',  'n1a', 'n7b', 'n6b', 'n5b',  'n0', 'p2', 'p4', 'p6',  'p8', 'x2', 'p10'];

async function open(width, height, { bots = 3, full = false, noFonts = false } = {}) {
  const mobile = width < 768 || height < 600;
  const ctx = await browser.newContext({ viewport: { width, height }, hasTouch: mobile, isMobile: mobile, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  // no web fonts: an offline first visit, or a CI box whose fallback font is wider than Jersey 10
  if (noFonts) await page.route(/fonts\.(googleapis|gstatic)\.com/, r => r.abort());
  await page.goto(URL);
  await page.evaluate(() => document.fonts.ready);
  const deck = full ? [...FULL, ...B.newDeck().filter(c => !FULL.includes(c))] : undefined;
  await page.evaluate(([b, d]) => { window.__blip.instant = true; window.__blip.newGame({ seed: 4, bots: b, deck: d, dealer: b }); }, [bots, deck]);
  if (full) {
    // everyone hits until the stacked cards are out (bots may stay early: that is fine)
    for (let k = 0; k < 40; k++) {
      const s = await page.evaluate(() => window.__blip.state());
      if (s.pending.type !== 'turn') break;
      if (s.pending.player === 0) { if (s.players[0].hand.nums.length + s.players[0].hand.mods.length >= 9) break; await page.evaluate(() => window.__blip.act({ type: 'hit' })); }
      else await page.evaluate(() => window.__blip.fastForward(1));
    }
  }
  await page.evaluate(() => { window.__blip.instant = false; });
  await page.waitForTimeout(450);
  return { ctx, page, errors };
}
const rect = (page, sel) => page.locator(sel).first().evaluate(e => { const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height, r: r.right, b: r.bottom }; });
const sideLayout = page => page.evaluate(() => matchMedia('(min-aspect-ratio:5/3) and (max-height:540px)').matches);
const apart = (a, b) => a.r <= b.x + 1 || b.r <= a.x + 1 || a.b <= b.y + 1 || b.b <= a.y + 1;

async function check(page, w, h, label) {
  const seats = await page.$$eval('.seat', es => es.map(e => { const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, r: r.right, b: r.bottom, w: r.width, h: r.height }; }));
  for (const s of seats) assert.ok(s.x >= 0 && s.y >= 0 && s.r <= w + 0.5 && s.b <= h + 0.5, `${label}: a seat is off screen`);
  for (let i = 0; i < seats.length; i++) for (let j = i + 1; j < seats.length; j++) assert.ok(apart(seats[i], seats[j]), `${label}: seats ${i} and ${j} overlap`);
  // every card sits inside its own hand area and is big enough to read
  const bad = await page.$$eval('.seat', es => es.flatMap(e => {
    const h = e.querySelector('.hand').getBoundingClientRect();
    return [...e.querySelectorAll('.hand .card')].map(c => { const r = c.getBoundingClientRect(); return { p: e.dataset.p, out: r.x < h.x - 1 || r.right > h.right + 1 || r.y < h.y - 1 || r.bottom > h.bottom + 1, w: r.width }; })
      .filter(c => c.out || c.w < 26);
  }));
  assert.deepEqual(bad, [], `${label}: cards spill out of their hand or are too small`);
  // the cards of one hand never hide a neighbour's number corner completely
  const header = await rect(page, 'header'), footer = await rect(page, 'footer'), mid = await rect(page, '#mid');
  for (const s of seats) {
    assert.ok(apart(s, header) && apart(s, footer), `${label}: a seat runs under the score boxes or buttons`);
    assert.ok(apart(s, mid), `${label}: a seat runs under the deck strip`);
  }
  for (const id of ['#hitBtn', '#stayBtn', '#optBtn']) {
    const r = await rect(page, id);
    assert.ok(r.x >= 0 && r.y >= 0 && r.r <= w && r.b <= h, `${label}: ${id} is on screen`);
    assert.ok(r.w >= 44 && r.h >= 44, `${label}: ${id} is a comfortable tap target (${r.w}x${r.h})`);
    assert.ok(await page.locator(id).evaluate(e => e.scrollWidth <= e.clientWidth), `${label}: ${id} label fits`);
  }
  for (const id of ['#totB', '#leadB']) {
    const r = await rect(page, id);
    assert.ok(r.x >= 0 && r.y >= 0 && r.r <= w && r.b <= h, `${label}: ${id} is on screen`);
  }
}

test('phones held upright stack the bots as rows; everything fits with full hands', async () => {
  for (const [w, h] of PORTRAIT) for (const bots of [2, 3]) {
    const { ctx, page, errors } = await open(w, h, { bots, full: true });
    assert.ok(!(await sideLayout(page)));
    await check(page, w, h, `${w}x${h} ${bots} bots`);
    // your own cards are the biggest on the table
    const mine = await rect(page, '#meSeat .card'), theirs = await rect(page, '#bots .card');
    assert.ok(mine.w > theirs.w, `${w}x${h}: your cards are bigger than the bots'`);
    assert.deepEqual(errors, []);
    await ctx.close();
  }
});

test('with no web fonts (offline, or a wider fallback font) every phone still fits and every label fits', async () => {
  for (const [w, h] of [[320, 568], ...PORTRAIT, ...LANDSCAPE]) {
    const { ctx, page, errors } = await open(w, h, { bots: 3, full: true, noFonts: true });
    assert.ok(await page.evaluate(() => ![...document.fonts].some(f => f.status === 'loaded')), 'the web fonts are really blocked');
    await check(page, w, h, `${w}x${h} no web fonts`);
    assert.deepEqual(errors, []);
    await ctx.close();
  }
});

test('phones held sideways put the score boxes left and the buttons right', async () => {
  for (const [w, h] of LANDSCAPE) {
    const { ctx, page, errors } = await open(w, h, { full: true });
    assert.ok(await sideLayout(page));
    const table = await rect(page, '#table'), header = await rect(page, 'header'), footer = await rect(page, 'footer');
    assert.ok(header.r <= table.x + 1 && footer.x >= table.r - 1, 'header and footer sit beside the table');
    await check(page, w, h, `${w}x${h}`);
    assert.deepEqual(errors, []);
    await ctx.close();
  }
});

test('tablets and desktops fit, with 2 and 3 bots', async () => {
  for (const [w, h] of BIG) for (const bots of [2, 3]) {
    const { ctx, page, errors } = await open(w, h, { bots, full: bots === 3 });
    await check(page, w, h, `${w}x${h} ${bots} bots`);
    assert.deepEqual(errors, []);
    await ctx.close();
  }
});

test('the target picker covers each seat it offers with a big button', async () => {
  for (const [w, h] of [[390, 844], [844, 390], [1280, 800]]) {
    const mobile = w < 768 || h < 600;
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: mobile, isMobile: mobile });
    const page = await ctx.newPage();
    await page.goto(URL);
    const deck = ['halt1', ...B.newDeck().filter(c => c !== 'halt1')];
    await page.evaluate(d => { window.__blip.instant = true; window.__blip.newGame({ seed: 4, bots: 3, deck: d, dealer: 3 }); window.__blip.instant = false; }, deck);
    await page.waitForSelector('#table.picking .seat.can .pick', { timeout: 10000 });
    await page.waitForTimeout(300);
    const picks = await page.$$eval('#table.picking .seat.can .pick', es => es.map(e => { const r = e.getBoundingClientRect(); return { w: r.width, h: r.height }; }));
    assert.equal(picks.length, 4, `${w}x${h}`);
    for (const p of picks) assert.ok(p.w >= 44 && p.h >= 44, `${w}x${h}: pick target ${p.w}x${p.h}`);
    // the seat under each pick button really receives the tap
    const hits = await page.$$eval('.seat.can .pick', es => es.map(e => { const r = e.getBoundingClientRect(); return document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)?.closest('.pick') === e; }));
    assert.ok(hits.every(Boolean), `${w}x${h}: a pick button is covered`);
    await ctx.close();
  }
});

test('the table follows the screen when it turns', async () => {
  const { ctx, page, errors } = await open(390, 844, { full: true });
  await page.setViewportSize({ width: 844, height: 390 });
  await page.waitForTimeout(500);
  assert.ok(await sideLayout(page));
  await check(page, 844, 390, 'turned to landscape');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(500);
  await check(page, 390, 844, 'turned back');
  assert.deepEqual(errors, []);
  await ctx.close();
});
