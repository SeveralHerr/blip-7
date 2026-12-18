// Plays the game in a browser: a new game from the title, hitting and staying, the must-hit rule,
// giving an action card with the target picker, the round summary and recap, a whole game to the
// end, and resuming a saved game.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { serve } from './serve.mjs';
import '../engine.js';

const B = globalThis.Blip7;
let URL, site; // served over http: see serve.mjs
const KEY = 'blip7-v1';
let browser;

before(async () => { site = await serve(); URL = site.url; browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH }); });
after(async () => { await browser.close(); site.close(); });

async function open({ width = 1280, height = 800, mobile = false, saved } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height }, hasTouch: mobile, isMobile: mobile, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.addInitScript(() => { window.BLIP7_SEED = 3; });
  // fast bots and no first-time tips, so the tests don't wait on them; seeded only while no save exists,
  // so a reload keeps what the test saved
  await page.addInitScript(([k, v]) => { if (localStorage.getItem(k) === null) localStorage.setItem(k, v); },
    [KEY, JSON.stringify(saved || { prefs: { speed: 'fast' }, seen: Object.fromEntries(['num', 'mod', 'x2', 'halt', 'triple', 'life', 'target', 'bust', 'lifeUsed', 'stay', 'blip7', 'reshuffle', 'round', 'must'].map(k => [k, 1])) })]);
  await page.goto(URL);
  return { ctx, page, errors };
}
const state = page => page.evaluate(() => window.__blip.state());
const idle = page => page.waitForFunction(() => !window.__blip.busy, null, { timeout: 20000 });
// waits until it is the human's decision of the given type (bots play at their own pace meanwhile)
const myMove = (page, type = 'turn') => page.waitForFunction(t => { const b = window.__blip, s = b.state(); return !b.busy && s.pending.type === t && s.pending.player === 0; }, type, { timeout: 30000 });
const text = (page, sel) => page.locator(sel).textContent();
// A deck with the given cards on top and the rest after, in the engine's own order.
const deckWith = top => [...top, ...B.newDeck().filter(c => !top.includes(c))];

test('New game deals one card each and hands you the first turn, with no odds on the table', async () => {
  const { ctx, page, errors } = await open();
  assert.ok(await page.locator('#title').isVisible());
  assert.ok(await page.locator('#contBtn').isHidden(), 'nothing to continue yet');
  await page.click('#playBtn');
  assert.ok(await page.locator('#title').isHidden());
  await myMove(page);
  const s = await state(page);
  assert.equal(s.players.length, 4);
  assert.equal(s.round, 1);
  for (const p of s.players) assert.ok(p.hand.nums.length + p.hand.mods.length + (p.hand.life ? 1 : 0) <= 1 || p.status !== 'in');
  assert.equal(await page.locator('.seat').count(), 4);
  assert.ok(await page.locator('#hitBtn').isEnabled());
  // like the real game: no coach, no odds, no percentages anywhere on the table
  assert.equal(await page.locator('#coach, .pips, .bubble, .card[data-risk]').count(), 0);
  assert.doesNotMatch(await page.locator('#app').innerText(), /%|coach|odds/i);
  assert.ok(await page.locator('#meSeat .badge').isHidden(), 'no sticker while you are still in');
  assert.equal(await page.locator('header .box').count(), 2, 'two score boxes, like the siblings');
  assert.match(await text(page, '#say'), /Your turn/);
  // every card in a hand is drawn face up with a label
  const cards = await page.locator('#meSeat .card').count();
  assert.ok(cards >= 1);
  assert.ok((await page.locator('#meSeat .card').first().getAttribute('aria-label')).length >= 1);
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('hit until you stay or bust: cards land in your hand and the badge follows', async () => {
  const { ctx, page, errors } = await open();
  await page.click('#playBtn');
  for (let k = 0; k < 12; k++) {
    await myMove(page).catch(() => {});
    const s = await state(page);
    const me = s.players[0];
    if (s.pending.type !== 'turn' || s.pending.player !== 0 || me.status !== 'in') break;
    if (me.hand.nums.length >= 3) { await page.keyboard.press('s'); break; }
    const before = me.hand.nums.length + me.hand.mods.length;
    await page.click('#hitBtn');
    await idle(page);
    const after = (await state(page)).players[0];
    assert.ok(after.hand.nums.length + after.hand.mods.length >= before || after.status !== 'in' || after.hand.life, 'a hit adds a card');
  }
  await idle(page);
  const me = (await state(page)).players[0];
  assert.notEqual(me.status, 'in', 'you stayed or busted');
  const badge = await text(page, '#meSeat .badge');
  assert.ok(['Stayed', 'Busted', 'Blip 7!', 'Halted'].includes(badge), badge);
  assert.ok(await page.locator('#hitBtn').isDisabled(), 'no more hits once you are out');
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('an action card asks who gets it: valid seats glow, a number key picks, and the must-hit rule follows', async () => {
  const { ctx, page, errors } = await open();
  await page.waitForFunction(() => !!window.__blip);
  // you (seat 0) are dealt a Halt first
  await page.evaluate(d => window.__blip.newGame({ seed: 5, bots: 3, deck: d, dealer: 3 }), deckWith(['halt1', 'n5a', 'n6a', 'n7a', 'n8a']));
  await myMove(page, 'target');
  const s = await state(page);
  assert.deepEqual(s.pending.options, [0, 1, 2, 3]);
  assert.ok(await page.locator('#table.picking').count());
  assert.equal(await page.locator('#table.picking .seat.can .pick').count(), 4);
  assert.ok(await page.locator('#meSeat .card.held').isVisible(), 'the Halt hovers over your seat');
  assert.match(await text(page, '#say'), /Who gets your Halt/);
  await page.keyboard.press('2'); // seat 2 on screen = Mossy
  await page.waitForFunction(() => window.__blip.state().players[1].status === 'halted', null, { timeout: 10000 });
  await myMove(page);
  assert.equal(await text(page, '.seat[data-p="1"] .badge'), 'Halted');
  assert.equal(await page.locator('#table.picking').count(), 0);
  // you gave your only card away: you hold nothing, so Stay is off until you hit
  const t = await state(page);
  assert.equal(t.pending.canStay, false);
  assert.ok(await page.locator('#stayBtn').isDisabled());
  assert.ok(await page.locator('#hitBtn').isEnabled());
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('tapping a glowing seat gives the card to that player', async () => {
  const { ctx, page, errors } = await open({ width: 390, height: 844, mobile: true });
  await page.waitForFunction(() => !!window.__blip);
  await page.evaluate(d => window.__blip.newGame({ seed: 5, bots: 2, deck: d, dealer: 2 }), deckWith(['triple1', 'n5a', 'n6a', 'n9a', 'n10a', 'n11a', 'n12a']));
  await myMove(page, 'target');
  await page.locator('.seat[data-p="2"] .pick').tap();
  await page.waitForFunction(() => { const s = window.__blip.state(); return s.players[2].hand.nums.length >= 2 || s.players[2].status !== 'in'; }, null, { timeout: 15000 });
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('the round summary breaks the scores down, Next round deals again, and Recap replays it', async () => {
  const { ctx, page, errors } = await open();
  await page.waitForFunction(() => !!window.__blip);
  await page.evaluate(() => { window.__blip.instant = true; window.__blip.newGame({ seed: 9, bots: 3 }); });
  // play on, one decision at a time, until the first round is over
  for (let k = 0; k < 400; k++) {
    const s = await state(page);
    if (s.pending.type === 'nextRound' && s.round === 1) break;
    await page.evaluate(() => window.__blip.fastForward(1, true));
  }
  assert.ok(await page.locator('#sumOv').isVisible());
  assert.match(await text(page, '#sumT'), /Round 1 over/);
  assert.equal(await page.locator('#sumTab tr').count(), 5, 'a header and a row per player');
  const s = await state(page);
  const rows = await page.locator('#sumTab tr .tt span').allTextContents();
  assert.deepEqual(rows.map(Number), s.players.map(p => p.total), 'totals counted up to the real totals');
  assert.equal(await text(page, '#sumBtn'), 'Next round');
  await page.evaluate(() => { window.__blip.instant = false; });
  await page.click('#sumBtn');
  await page.waitForFunction(() => window.__blip.state().round === 2, null, { timeout: 5000 });
  await idle(page);
  // Options > Last round shows the last round again, with what happened in it
  await page.click('#optBtn');
  assert.ok(await page.locator('#optRecap').isEnabled());
  await page.click('#optRecap');
  assert.ok(await page.locator('#optOv').isHidden());
  assert.ok(await page.locator('#sumOv').isVisible());
  assert.match(await text(page, '#sumT'), /Last round: round 1/);
  assert.ok(await page.locator('#sumLog').isVisible());
  assert.ok((await page.locator('#sumLog div').count()) > 0);
  await page.click('#sumBtn');
  assert.ok(await page.locator('#sumOv').isHidden());
  assert.equal((await state(page)).round, 2, 'closing the recap changes nothing');
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('a whole fast-forwarded game ends on the game over screen with a winner past 200', async () => {
  for (const bots of [2, 3]) {
    const { ctx, page, errors } = await open();
    await page.waitForFunction(() => !!window.__blip);
    await page.evaluate(b => { window.__blip.instant = true; window.__blip.newGame({ seed: 21 + b, bots: b }); window.__blip.fastForward(1e5, true); }, bots);
    const s = await state(page);
    assert.equal(s.pending.type, 'gameOver');
    assert.equal(s.players.length, bots + 1);
    const w = s.pending.winner;
    assert.ok(s.players[w].total >= 200);
    assert.ok(await page.locator('#overOv').isVisible());
    assert.match(await text(page, "#overLogo"), /YOU.(WIN|LOSE)/);
    assert.equal(await page.locator('#overTab tr').count(), bots + 1);
    // Play again starts a fresh game
    await page.click('#againBtn');
    assert.ok(await page.locator('#overOv').isHidden());
    await page.waitForFunction(() => window.__blip.state().round === 1);
    assert.deepEqual(errors, []);
    await ctx.close();
  }
});

test('a game in progress is saved and resumes after a reload', async () => {
  const { ctx, page, errors } = await open();
  await page.click('#playBtn');
  await myMove(page);
  await page.click('#hitBtn');
  await idle(page);
  const before = await state(page);
  await page.reload();
  assert.ok(await page.locator('#contBtn').isVisible(), 'Continue is offered');
  assert.deepEqual(await state(page), before, 'the saved state is the one that was playing');
  await page.click('#contBtn');
  assert.ok(await page.locator('#title').isHidden());
  await idle(page);
  const after = await state(page);
  assert.equal(after.round, before.round);
  assert.deepEqual(after.players[0].hand, before.players[0].hand);
  // the table shows the saved cards
  const shown = await page.locator('#meSeat .hand .card').evaluateAll(es => es.map(e => e.dataset.id).sort());
  const h = before.players[0].hand;
  assert.deepEqual(shown, [...h.nums, ...h.mods, ...(h.life ? [h.life] : [])].sort());
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('the bot count on the title is remembered and used', async () => {
  const { ctx, page, errors } = await open();
  await page.click('#bots2');
  assert.match(await page.locator('#bots2').getAttribute('class'), /\bon\b/);
  await page.reload();
  assert.match(await page.locator('#bots2').getAttribute('class'), /\bon\b/);
  await page.click('#playBtn');
  await idle(page);
  assert.equal((await state(page)).players.length, 3);
  assert.equal(await page.locator('#bots .seat').count(), 2);
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('How to play shows every kind of card and marks the house rules', async () => {
  const { ctx, page, errors } = await open();
  await page.click('#helpBtn');
  assert.ok(await page.locator('#helpOv').isVisible());
  assert.equal(await page.locator('#helpBody .nums .card').count(), 13);
  for (const name of ['Halt', 'Triple', 'Extra Life', '+2', '+10', 'x2']) assert.ok(await page.locator(`#helpBody .card[aria-label="${name}"]`).count(), name);
  const body = await text(page, '#helpBody');
  for (const classic of ['Freeze', 'Flip Three', 'Second Chance', 'Flip 7']) assert.ok(body.includes(classic), classic);
  assert.equal(await page.locator('#helpBody .house').count(), 3);
  await page.keyboard.press('Escape');
  assert.ok(await page.locator('#helpOv').isHidden());
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('keyboard only: Enter starts, H and S play, number keys pick, Enter deals the next round', async () => {
  const { ctx, page, errors } = await open();
  await page.waitForFunction(() => !!window.__blip);
  // Enter on the title starts a game (the main button has the focus)
  await page.keyboard.press('Enter');
  assert.ok(await page.locator('#title').isHidden());
  // play round 1 with the keyboard alone: hit (H) while holding under 3 cards, then stay (S); pick seats with 1-4
  for (let k = 0; k < 60; k++) {
    await page.waitForFunction(() => { const b = window.__blip, s = b.state(); return !b.busy && (s.pending.player === 0 || s.pending.type === 'nextRound' || s.pending.type === 'gameOver'); }, null, { timeout: 30000 });
    const s = await state(page);
    if (s.pending.type === 'nextRound' || s.pending.type === 'gameOver') break;
    if (s.pending.type === 'target') await page.keyboard.press(String(s.pending.options[0] + 1));
    else await page.keyboard.press(s.pending.canStay && s.players[0].hand.nums.length >= 2 ? 's' : 'h');
    await idle(page);
  }
  await page.waitForSelector('#sumOv:not([hidden])', { timeout: 10000 });
  assert.equal((await state(page)).round, 1);
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => window.__blip.state().round === 2, null, { timeout: 10000 });
  // R opens the recap and Escape closes it
  await idle(page);
  await page.keyboard.press('r');
  assert.ok(await page.locator('#sumOv').isVisible());
  await page.keyboard.press('Escape');
  assert.ok(await page.locator('#sumOv').isHidden());
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('the target picker shows each seat\'s points and gives no advice', async () => {
  const { ctx, page, errors } = await open();
  await page.waitForFunction(() => !!window.__blip);
  await page.evaluate(d => window.__blip.newGame({ seed: 5, bots: 3, deck: d, dealer: 3 }), deckWith(['halt1', 'n5a', 'n6a', 'n7a', 'n8a']));
  await myMove(page, 'target');
  assert.equal(await page.locator('#table.picking .seat.can').count(), 4, 'every seat still in can take the Halt');
  assert.equal(await page.locator('.cp, .seat.sug').count(), 0, 'no coach pick');
  assert.match(await text(page, '.seat[data-p="1"] .pick .pp'), /^0\+0$/, 'total + round points (nobody dealt yet)');
  assert.match(await text(page, '#say'), /press its number/);
  assert.deepEqual(errors, []);
  await ctx.close();
});

// A saved game from round 1, as the engine makes it, for the tamper tests below.
function savedGame() {
  let s = B.newGame({ players: [{ name: 'You', bot: false }, { name: 'Mossy', bot: true, style: 'careful' }, { name: 'Juniper', bot: true, style: 'steady' }, { name: 'Rocket', bot: true, style: 'bold' }], seed: 11 });
  s = B.act(s, { type: 'nextRound' }).state;
  const last = { round: 1, scores: s.players.map((p, i) => ({ player: i, ...B.roundScore(s, i) })), totals: s.players.map(() => 0), log: ['Round 1.'] };
  return { S: s, last, prefs: { speed: 'fast' }, seen: Object.fromEntries(['num', 'mod', 'x2', 'halt', 'triple', 'life', 'target', 'bust', 'lifeUsed', 'stay', 'blip7', 'reshuffle', 'round', 'must'].map(k => [k, 1])) };
}
const XSS = '<img src=x onerror=pwned()>';
async function openTampered(saved) {
  const o = await open({ saved });
  await o.page.addInitScript(() => { window.pwned = () => { window.__pwned = true; }; });
  await o.page.reload(); // the init script above runs from here on; the save stays as written
  return o;
}

test('script in a saved name, bot style or recap log never runs, and the names come back from the game', async () => {
  const saved = savedGame();
  saved.S.players[0].name = XSS; saved.S.players[1].name = XSS; saved.last.log = [XSS, 'ok'];
  const { ctx, page, errors } = await openTampered(saved);
  await page.click('#contBtn');
  await idle(page);
  assert.equal(await text(page, '.seat[data-p="1"] .who'), 'Mossy', 'the bot name is rebuilt from its style');
  assert.equal(await page.locator('#app img').count(), 0);
  await page.keyboard.press('r');
  assert.equal(await page.locator('#sumLog img').count(), 0, 'the recap shows the log as text');
  assert.match(await text(page, '#sumLog'), /onerror/);
  assert.equal(await page.evaluate(() => window.__pwned || false), false);
  assert.deepEqual(errors.filter(e => !/net::|Failed to load/.test(e)), []);
  await ctx.close();
});

test('a save with an unknown bot style or a made-up card id is dropped: the title offers a fresh game', async () => {
  for (const tamper of [s => { s.S.players[2].style = XSS; }, s => { s.S.players[0].hand.mods.push(`p${XSS}`); }, s => { s.S.deck[0] = 'zz'; }]) {
    const saved = savedGame(); tamper(saved);
    const { ctx, page, errors } = await openTampered(saved);
    assert.ok(await page.locator('#title').isVisible());
    assert.ok(await page.locator('#contBtn').isHidden(), 'nothing to continue');
    await page.click('#playBtn');
    await myMove(page);
    assert.equal(await page.evaluate(() => window.__pwned || false), false);
    assert.deepEqual(errors, []);
    await ctx.close();
  }
});

test('a corrupt save (missing seat, missing hand) boots to the title and New game works', async () => {
  for (const tamper of [s => { s.S.players[1] = null; }, s => { delete s.S.players[2].hand; }, s => { s.S.pending = { type: 'turn', player: 9 }; }, s => { s.last = { scores: 'x' }; s.seen = 'x'; }]) {
    const saved = savedGame(); tamper(saved);
    const { ctx, page, errors } = await openTampered(saved);
    assert.ok(await page.locator('#title').isVisible());
    await page.click(await page.locator('#contBtn').isVisible() ? '#contBtn' : '#playBtn');
    await myMove(page);
    assert.deepEqual(errors, []);
    await ctx.close();
  }
});
