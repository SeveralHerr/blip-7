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
  // every card sits inside its own hand area and is big enough to read. getBoundingClientRect is the
  // turned card's bounding box, so tilted seats and your fanned hand are gated on what they really cover.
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
  // the deck and discard pile sit side by side in the middle of the table, like a real one, clear of
  // every hand and of the message line
  const table = await rect(page, '#table'), piles = await rect(page, '#piles'), msg = await rect(page, '#msg');
  assert.ok(Math.abs(piles.x + piles.w / 2 - (table.x + table.w / 2)) <= 6, `${label}: the piles are centred on the table (${piles.x + piles.w / 2} vs ${table.x + table.w / 2})`);
  const deck = await rect(page, '#deck'), disc = await rect(page, '#disc');
  assert.ok(Math.abs(deck.y - disc.y) < 1 && deck.r <= disc.x, `${label}: deck and discard sit side by side`);
  assert.ok(apart(piles, msg), `${label}: the message runs over the piles`);
  assert.ok(msg.x >= table.x - 1 && msg.r <= table.r + 1, `${label}: the message stays on the table`);
  const cards = await page.$$eval('.seat .hand .card', es => es.map(c => { const r = c.getBoundingClientRect(); return { x: r.x, y: r.y, r: r.right, b: r.bottom }; }));
  for (const c of cards) assert.ok(apart(c, piles) && apart(c, msg), `${label}: a hand runs over the piles or the message`);
  // seat text (name, totals, sticker, dealer chip) turns with its hand: its turned bounding box stays on
  // screen and clear of every other seat's text and cards
  const texts = await page.$$eval('.seat', es => es.map(e => ({ p: e.dataset.p,
    boxes: [...e.querySelectorAll('.info .who, .info .tot, .info .badge:not([hidden]), .info .dealer:not([hidden])')].map(t => { const r = t.getBoundingClientRect(); return { x: r.x, y: r.y, r: r.right, b: r.bottom }; }),
    cards: [...e.querySelectorAll('.hand .card')].map(c => { const r = c.getBoundingClientRect(); return { x: r.x, y: r.y, r: r.right, b: r.bottom }; }) })));
  for (const s of texts) for (const t of s.boxes) {
    assert.ok(t.x >= 0 && t.y >= 0 && t.r <= w + 0.5 && t.b <= h + 0.5, `${label}: seat ${s.p} text is off screen`);
    for (const [name, o] of [['score boxes', header], ['buttons', footer], ['piles', piles], ['message', msg]]) assert.ok(apart(t, o), `${label}: seat ${s.p} text runs under the ${name} (${JSON.stringify([t, o])})`);
    for (const o of texts) if (o !== s) for (const x of [...o.boxes, ...o.cards]) assert.ok(apart(t, x), `${label}: seat ${s.p} text overlaps seat ${o.p} (${JSON.stringify([t, x])})`);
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
    // the pick labels stay upright even where the seat's own text turns with its hand
    const upright = await page.$$eval('.seat.can .pick', es => es.every(e => { for (let n = e; n && n !== document.body; n = n.parentElement) if (getComputedStyle(n).transform !== 'none' && !n.classList.contains('seat')) return false; return true; }));
    assert.ok(upright, `${w}x${h}: a pick label is turned`);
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

// The bots sit in an arc like a real table (owner's sketch, 2026-12-18): an arch over the top, the left
// hand rising toward the middle (counter-clockwise), the right mirrored, outer hands lower; no panels.
const turns = page => page.$$eval('#bots .seat', es => es.map(e => {
  const cs = [...e.querySelectorAll('.hand .card')];
  const ys = cs.map(c => { const r = c.getBoundingClientRect(); return r.y + r.height / 2; });
  // the name line's turn, and where its centre sits in the hand's own (turned) frame: how far above the
  // top edge of the cards, measured across the tilt
  const m = new DOMMatrix(getComputedStyle(e.querySelector('.info')).transform), ti = Math.round(Math.atan2(m.b, m.a) * 1800 / Math.PI) / 10;
  const r0 = (parseFloat(cs[0]?.style.rotate) || 0) * Math.PI / 180, cx = cs.reduce((a, c) => { const r = c.getBoundingClientRect(); return [a[0] + r.x + r.width / 2, a[1] + r.y + r.height / 2]; }, [0, 0]).map(v => v / (cs.length || 1));
  const across = (x, y) => -(x - cx[0]) * Math.sin(r0) + (y - cx[1]) * Math.cos(r0);
  const nm = e.querySelector('.info .who').getBoundingClientRect(), ch = cs[0]?.offsetHeight || 0;
  return { r: cs.map(c => parseFloat(c.style.rotate) || 0), y: ys.reduce((a, b) => a + b, 0) / (ys.length || 1), bg: getComputedStyle(e).backgroundColor, shadow: getComputedStyle(e).boxShadow,
    ti, above: -ch / 2 - across(nm.x + nm.width / 2, nm.y + nm.height / 2) };
}));
test('bots sit in an arc: outer hands tilt toward the middle and sit lower; seats have no panels', async () => {
  for (const [w, h] of [[1280, 800], [1920, 1080], [844, 390]]) {
    const { ctx, page, errors } = await open(w, h, { bots: 3, full: true });
    const [l, m, r] = await turns(page);
    assert.ok(l.r.length && m.r.length && r.r.length, `${w}x${h}: every bot holds cards`);
    assert.ok(l.r.every(a => a <= -10 && a >= -25), `${w}x${h}: left hand turns counter-clockwise (${l.r})`);
    assert.ok(r.r.every(a => a >= 10 && a <= 25), `${w}x${h}: right hand turns clockwise (${r.r})`);
    assert.ok(m.r.every(a => a === 0), `${w}x${h}: the middle hand is straight`);
    assert.equal(l.r[0], -r.r[0], `${w}x${h}: the outer seats mirror each other`);
    assert.ok(l.y > m.y && r.y > m.y, `${w}x${h}: outer hands sit lower than the middle one`);
    // each seat's name line turns with its hand and sits just above its cards, across the tilt
    for (const s of [l, m, r]) assert.ok(Math.abs(s.ti - s.r[0]) < 0.2, `${w}x${h}: the name line turns with the hand (${s.ti} vs ${s.r[0]})`);
    for (const s of [l, r]) assert.ok(s.above > 0 && s.above < 24, `${w}x${h}: the name line sits just above the cards (${s.above.toFixed(1)}px)`);
    for (const s of [l, m, r]) assert.ok(s.bg === 'rgba(0, 0, 0, 0)' && s.shadow === 'none', `${w}x${h}: a seat has no panel`);
    assert.ok(await page.$$eval('#meSeat', es => es.every(e => getComputedStyle(e).backgroundColor === 'rgba(0, 0, 0, 0)' && getComputedStyle(e).boxShadow === 'none')), 'your seat has no panel');
    assert.deepEqual(errors, []);
    await ctx.close();
  }
  // two bots: both are outer seats, tilted symmetrically
  const { ctx, page } = await open(1280, 800, { bots: 2, full: true });
  const two = await turns(page);
  assert.equal(two.length, 2);
  assert.ok(two[0].r[0] < 0 && two[1].r[0] > 0 && two[0].r[0] === -two[1].r[0], `2 bots: mirrored tilt (${two[0].r[0]}, ${two[1].r[0]})`);
  await ctx.close();
  // phones upright stack the bots as rows: no tilt
  const p = await open(390, 844, { bots: 3, full: true });
  assert.ok((await turns(p.page)).every(s => s.r.every(a => a === 0) && s.ti === 0), 'portrait bot hands and their text are straight');
  await p.ctx.close();
});

test('a card dealt to a tilted seat flies from the deck and lands in place without a pop', async () => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();
  await page.goto(URL);
  await page.evaluate(() => document.fonts.ready);
  const run = await page.evaluate(() => new Promise(res => {
    const rows = [], t0 = performance.now();
    window.__blip.newGame({ seed: 7, bots: 3, dealer: 0 });
    const d = document.getElementById('deck').getBoundingClientRect(), deck = [d.x + d.width / 2, d.y + d.height / 2];
    const tick = () => {
      const c = document.querySelector('.seat[data-p="1"] .hand .card');
      if (c) { const r = c.getBoundingClientRect(); rows.push([r.x + r.width / 2, r.y + r.height / 2]); }
      if (performance.now() - t0 < 2200) requestAnimationFrame(tick); else res({ deck, rows, rot: c && parseFloat(c.style.rotate) });
    };
    requestAnimationFrame(tick);
  }));
  assert.ok(run.rot < 0, 'the left seat is tilted');
  assert.ok(run.rows.length > 10, 'the deal was sampled');
  const [x0, y0] = run.rows[0], [x1, y1] = run.rows.at(-1), [xp, yp] = run.rows.at(-2);
  assert.ok(Math.hypot(x0 - run.deck[0], y0 - run.deck[1]) < 4, `the card starts on the deck (${x0},${y0} vs ${run.deck})`);
  assert.ok(Math.hypot(x1 - xp, y1 - yp) < 0.5, 'the card has come to rest');
  // once the card is near its place it only eases in (with its small lift-and-settle): no jump into the tilted place
  const near = run.rows.findIndex(([x, y]) => Math.hypot(x - x1, y - y1) < 20);
  assert.ok(near > 1, 'the card was seen in flight');
  for (let k = near + 1; k < run.rows.length; k++) assert.ok(Math.hypot(run.rows[k][0] - run.rows[k - 1][0], run.rows[k][1] - run.rows[k - 1][1]) < 20, `no pop on landing (frame ${k})`);
  await ctx.close();
});
