// The rules, without a browser: the deck, dealing, hit and stay, busts, Halt, Triple, Extra Life,
// Blip 7, modifiers, scoring, reshuffles, game end, the coach and the bots.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import '../engine.js';

const B = globalThis.Blip7;
const PLAYERS = [{ name: 'You', bot: false }, { name: 'Mossy', bot: true, style: 'careful' }, { name: 'Rocket', bot: true, style: 'bold' }];

// A game whose deck starts with `top` (deck[0] first), the rest in the plain order. Seat 2 deals,
// so round 1 deals seats 0, 1, 2 and seat 0 plays first. Returns the state after the deal.
function rig(top, { players = PLAYERS, dealer } = {}) {
  const deck = [...top, ...B.newDeck().filter(c => !top.includes(c))];
  return B.act(B.newGame({ players, seed: 7, deck, dealer }), { type: 'nextRound' });
}
// Applies actions in order; returns the last state and every event.
function play(state, ...actions) {
  const events = [];
  for (const a of actions) { const r = B.act(state, a); state = r.state; events.push(...r.events); }
  return { state, events };
}
// Moves cards from the deck straight into a player's hand (to build a position quickly).
function give(st, i, ids) {
  for (const id of ids) {
    st.deck.splice(st.deck.indexOf(id), 1);
    const d = B.CARDS[id];
    if (d.kind === 'num') st.players[i].hand.nums.push(id); else st.players[i].hand.mods.push(id);
  }
  return st;
}
const onTop = (st, ids) => { st.deck = [...ids, ...st.deck.filter(c => !ids.includes(c))]; return st; };
const HIT = { type: 'hit' }, STAY = { type: 'stay' }, NEXT = { type: 'nextRound' };
const to = target => ({ type: 'target', target });
const types = ev => ev.map(e => e.type);
const allCards = st => [...st.deck, ...st.discard, ...st.table, ...st.players.flatMap(p => B.handCards(p.hand))];

/* ---------- the deck ---------- */

test('the deck is 94 cards: 79 numbers (one 0, N copies of N), 9 actions, 6 modifiers', () => {
  const d = B.newDeck();
  assert.equal(d.length, 94);
  assert.equal(new Set(d).size, 94, 'ids are unique');
  const kinds = d.map(c => B.CARDS[c].kind);
  assert.equal(kinds.filter(k => k === 'num').length, 79);
  assert.equal(kinds.filter(k => k === 'action').length, 9);
  assert.equal(kinds.filter(k => k === 'mod').length, 6);
  for (let n = 0; n <= 12; n++) assert.equal(d.filter(c => B.CARDS[c].kind === 'num' && B.CARDS[c].value === n).length, Math.max(n, 1), `copies of ${n}`);
  for (const a of ['halt', 'triple', 'life']) assert.equal(d.filter(c => B.CARDS[c].value === a).length, 3);
  assert.deepEqual(d.filter(c => B.CARDS[c].kind === 'mod'), ['p2', 'p4', 'p6', 'p8', 'p10', 'x2']);
  assert.deepEqual(B.CARDS.n12l, { kind: 'num', value: 12, name: '12' });
  assert.equal(B.CARDS.life2.name, 'Extra Life');
  assert.equal(B.CARDS.halt1.name, 'Halt');
  assert.equal(B.CARDS.triple3.name, 'Triple');
  assert.equal(B.CARDS.p10.name, '+10');
});

test('a seed gives the same shuffle every time; another seed gives another', () => {
  const a = B.newGame({ players: PLAYERS, seed: 3 }), b = B.newGame({ players: PLAYERS, seed: 3 }), c = B.newGame({ players: PLAYERS, seed: 4 });
  assert.deepEqual(a.deck, b.deck);
  assert.notDeepEqual(a.deck, c.deck);
  assert.deepEqual([...a.deck].sort(), B.newDeck().sort());
  const r = B.seeded(9), s = B.seeded(9);
  for (let i = 0; i < 5; i++) { const x = r(); assert.equal(x, s()); assert.ok(x >= 0 && x < 1); }
});

/* ---------- dealing and turns ---------- */

test('a new game waits for round 1; the deal goes left of the dealer, dealer last', () => {
  const g = B.newGame({ players: PLAYERS, seed: 1 });
  assert.deepEqual(B.pending(g), { type: 'nextRound' });
  assert.equal(g.round, 0);
  const { state, events } = rig(['n1a', 'n2a', 'n3a']);
  assert.deepEqual(events, [
    { type: 'deal', dealer: 2, round: 1 },
    { type: 'draw', player: 0, card: 'n1a', deal: true },
    { type: 'draw', player: 1, card: 'n2a', deal: true },
    { type: 'draw', player: 2, card: 'n3a', deal: true },
  ]);
  assert.deepEqual(B.pending(state), { type: 'turn', player: 0, canStay: true });
});

test('play passes left after a hit or a stay; a stayed player is skipped', () => {
  let { state } = rig(['n1a', 'n2a', 'n3a', 'n4a']);
  ({ state } = play(state, HIT));
  assert.equal(B.pending(state).player, 1);
  ({ state } = play(state, STAY));
  assert.equal(B.pending(state).player, 2);
  ({ state } = play(state, STAY));
  assert.equal(B.pending(state).player, 0);
  assert.deepEqual(state.players[0].hand.nums, ['n1a', 'n4a']);
});

test('an action dealt is resolved at once, then the deal goes on; a halted player is skipped', () => {
  const r = rig(['halt1', 'n5a', 'n6a']);
  assert.deepEqual(types(r.events), ['deal', 'draw', 'actionDrawn']);
  assert.deepEqual(B.pending(r.state), { type: 'target', player: 0, card: 'halt1', options: [0, 1, 2] });
  assert.equal(r.state.players[1].hand.nums.length, 0, 'dealing paused');
  const { state, events } = play(r.state, to(1));
  assert.deepEqual(events, [
    { type: 'give', from: 0, to: 1, card: 'halt1' },
    { type: 'halt', player: 1 },
    { type: 'draw', player: 2, card: 'n5a', deal: true },
  ]);
  assert.equal(state.players[1].status, 'halted');
  assert.deepEqual(state.players[1].hand.nums, [], 'skipped by the rest of the deal');
  assert.deepEqual(state.table, ['halt1']);
});

test('you must hit while you hold no cards', () => {
  const { state } = play(rig(['halt1', 'n5a', 'n6a']).state, to(2));
  assert.deepEqual(B.pending(state), { type: 'turn', player: 0, canStay: false });
  assert.throws(() => B.act(state, STAY), /must hit/);
  assert.equal(B.hint(state, 0).advice, 'hit');
  const after = B.act(state, HIT).state;
  assert.deepEqual(after.players[0].hand.nums, ['n6a']);
});

test('dealer moves one seat left each round', () => {
  let { state } = rig(['n1a', 'n2a', 'n3a']);
  let events;
  ({ state, events } = play(state, STAY, STAY, STAY));
  assert.equal(types(events).at(-1), 'roundEnd');
  assert.deepEqual(state.players.map(p => p.total), [1, 2, 3]);
  ({ state, events } = play(state, NEXT));
  assert.deepEqual(events[0], { type: 'deal', dealer: 0, round: 2 });
  assert.deepEqual(events.filter(e => e.type === 'draw').map(e => e.player), [1, 2, 0]);
  assert.equal(B.pending(state).player, 1);
  assert.equal(allCards(state).length, 94);
  assert.deepEqual(state.table, []);
});

/* ---------- busts and Extra Life ---------- */

test('a duplicate number busts: 0 points and out', () => {
  const { state, events } = play(rig(['n5a', 'n1a', 'n2a', 'n5b']).state, HIT);
  assert.deepEqual(events.at(-1), { type: 'bust', player: 0, card: 'n5b' });
  assert.equal(state.players[0].status, 'busted');
  assert.equal(B.roundScore(state, 0).total, 0);
  assert.equal(B.roundScore(state, 0).busted, true);
  assert.equal(B.pending(state).player, 1);
});

test('Extra Life: kept when you have none, spent with the duplicate instead of busting', () => {
  let r = rig(['life1', 'n3a', 'n4a', 'n5a', 'n5b']);
  assert.ok(r.events.some(e => e.type === 'give' && e.from === 0 && e.to === 0 && e.card === 'life1'));
  assert.equal(r.state.players[0].hand.life, 'life1');
  assert.equal(B.pending(r.state).canStay, true, 'an Extra Life is a card you hold');
  assert.equal(B.bustChance(r.state, 0), 0);
  const { state, events } = play(r.state, HIT, STAY, STAY, HIT);
  assert.deepEqual(events.at(-1), { type: 'lifeUsed', player: 0, card: 'life1', dup: 'n5b' });
  assert.equal(state.players[0].status, 'in');
  assert.equal(state.players[0].hand.life, null);
  assert.deepEqual(state.players[0].hand.nums, ['n5a']);
  assert.deepEqual(state.discard.slice(-2), ['life1', 'n5b'], 'discarded at once, not left on the table');
  assert.deepEqual(state.table, []);
});

test('a second Extra Life goes to an active player without one', () => {
  const { state, events } = play(rig(['life1', 'n3a', 'life2', 'life3']).state, HIT);
  assert.equal(state.players[2].hand.life, 'life2');
  assert.deepEqual(events.slice(-2), [
    { type: 'actionDrawn', player: 0, card: 'life3', queued: false },
    { type: 'give', from: 0, to: 1, card: 'life3' },
  ], 'only seat 1 qualifies, so it goes there without asking');
  assert.equal(state.players[1].hand.life, 'life3');
  assert.equal(state.players[0].hand.life, 'life1');
});

test('a second Extra Life with nobody to take it is discarded', () => {
  const two = PLAYERS.slice(0, 2);
  const { state, events } = play(rig(['life1', 'life2', 'life3'], { players: two }).state, HIT);
  assert.deepEqual(events.at(-1), { type: 'lifeDiscarded', card: 'life3' });
  assert.deepEqual(state.discard.slice(-1), ['life3']);
});

test('a second Extra Life with several takers asks who gets it', () => {
  const { state } = play(rig(['life1', 'n3a', 'n4a', 'life2']).state, HIT);
  assert.deepEqual(B.pending(state), { type: 'target', player: 0, card: 'life2', options: [1, 2] });
  assert.throws(() => B.act(state, to(0)), /target must be/);
  assert.equal(B.act(state, to(2)).state.players[2].hand.life, 'life2');
});

/* ---------- Triple ---------- */

test('Triple: the target takes three cards; a Halt drawn during it waits, then is resolved', () => {
  let { state, events } = play(rig(['n1a', 'n2a', 'n3a', 'triple1', 'n4a', 'halt1', 'n5a']).state, HIT);
  assert.deepEqual(B.pending(state).options, [0, 1, 2]);
  ({ state, events } = play(state, to(1)));
  assert.deepEqual(events, [
    { type: 'give', from: 0, to: 1, card: 'triple1' },
    { type: 'tripleStart', player: 1 },
    { type: 'draw', player: 1, card: 'n4a', triple: true },
    { type: 'draw', player: 1, card: 'halt1', triple: true },
    { type: 'actionDrawn', player: 1, card: 'halt1', queued: true },
    { type: 'draw', player: 1, card: 'n5a', triple: true },
    { type: 'tripleEnd', player: 1 },
  ]);
  assert.deepEqual(B.pending(state), { type: 'target', player: 1, card: 'halt1', options: [0, 1, 2] });
  ({ state, events } = play(state, to(2)));
  assert.deepEqual(events, [{ type: 'give', from: 1, to: 2, card: 'halt1' }, { type: 'halt', player: 2 }]);
  assert.deepEqual(B.pending(state), { type: 'turn', player: 1, canStay: true });
  assert.deepEqual(state.players[1].hand.nums, ['n2a', 'n4a', 'n5a']);
});

test('Triple stops on a bust, and the actions it queued are dropped', () => {
  let { state } = play(rig(['n1a', 'n2a', 'n3a', 'triple1', 'halt1', 'n2b', 'n9a']).state, HIT);
  const { state: s, events } = play(state, to(1));
  assert.deepEqual(types(events), ['give', 'tripleStart', 'draw', 'actionDrawn', 'draw', 'bust', 'tripleEnd']);
  assert.equal(s.players[1].status, 'busted');
  assert.equal(s.deck[0], 'n9a', 'the third card was never taken');
  assert.ok(s.table.includes('halt1'));
  assert.equal(B.pending(s).player, 2);
});

test('nested Triples: one drawn during a Triple goes after it', () => {
  let { state } = play(rig(['n1a', 'n2a', 'n3a', 'triple1', 'triple2', 'n4a', 'n5a', 'n6a', 'n7a', 'n8a']).state, HIT, to(1));
  assert.deepEqual(B.pending(state), { type: 'target', player: 1, card: 'triple2', options: [0, 1, 2] });
  const { state: s, events } = play(state, to(2));
  assert.deepEqual(types(events), ['give', 'tripleStart', 'draw', 'draw', 'draw', 'tripleEnd']);
  assert.deepEqual(s.players[2].hand.nums, ['n3a', 'n6a', 'n7a', 'n8a']);
  assert.equal(B.pending(s).player, 1);
});

test('an Extra Life drawn during a Triple is kept at once and can save the same Triple', () => {
  const { state, events } = play(rig(['n1a', 'n2a', 'n3a', 'triple1', 'life1', 'n2b', 'n9a']).state, HIT, to(1));
  const i = types(events).indexOf('lifeUsed');
  assert.ok(i > types(events).lastIndexOf('give'), 'kept before the duplicate came');
  assert.equal(state.players[1].status, 'in');
  assert.deepEqual(state.players[1].hand.nums, ['n2a', 'n9a']);
});

test('Triple stops on Blip 7, and the round ends', () => {
  let { state } = rig(['n1a', 'n2a', 'n3a', 'triple1', 'n4a', 'n12a', 'n9a']);
  give(state, 1, ['n5a', 'n6a', 'n7a', 'n8a']); // seat 1 holds 2 5 6 7 8
  const { state: s, events } = play(state, HIT, to(1));
  assert.deepEqual(types(events).slice(-3), ['draw', 'blip7', 'roundEnd']);
  assert.equal(s.players[1].status, 'blip7');
  assert.equal(s.deck[0], 'n9a');
  assert.equal(B.roundScore(s, 1).total, 2 + 5 + 6 + 7 + 8 + 4 + 12 + 15);
});

/* ---------- Blip 7, scoring, the last player ---------- */

test('Blip 7 ends the round for everyone: 42 + 15 = 57, the others bank theirs', () => {
  let { state } = rig(['n0', 'n1a', 'n2a']);
  give(state, 0, ['n3a', 'n5a', 'n6a', 'n8a', 'n9a']);
  onTop(state, ['n11a']);
  const { state: s, events } = play(state, HIT);
  assert.deepEqual(types(events), ['draw', 'blip7', 'roundEnd']);
  const end = events.at(-1);
  assert.deepEqual(end.scores[0], { player: 0, numbers: 42, doubled: false, mods: 0, bonus: 15, total: 57, busted: false });
  assert.deepEqual(end.totals, [57, 1, 2]);
  assert.deepEqual(s.players.map(p => p.status), ['blip7', 'stayed', 'stayed']);
  assert.deepEqual(B.pending(s), { type: 'nextRound' });
});

test('modifiers and actions do not count toward the seven', () => {
  let { state } = rig(['n1a', 'n2a', 'n3a']);
  give(state, 0, ['n4a', 'n5a', 'n6a', 'n7a', 'n8a', 'p2', 'x2']); // six numbers, two modifiers
  onTop(state, ['p4']);
  const { state: s } = play(state, HIT);
  assert.equal(s.players[0].status, 'in');
  assert.equal(s.players[0].hand.nums.length, 6);
  assert.equal(s.players[0].hand.mods.length, 3);
});

test('scoring: 28 x2 +4 = 60; x2 doubles numbers only, never the +15', () => {
  let { state } = rig(['n10a', 'n1a', 'n2a']);
  give(state, 0, ['n12a', 'n6a', 'x2', 'p4']);
  assert.deepEqual(B.roundScore(state, 0), { numbers: 28, doubled: true, mods: 4, bonus: 0, total: 60, busted: false });
  give(state, 0, ['n0', 'n3a', 'n4a', 'n5a']);
  state.players[0].status = 'blip7';
  assert.equal(B.roundScore(state, 0).total, (28 + 12) * 2 + 4 + 15);
  give(state, 1, ['p10', 'p8']);
  assert.equal(B.roundScore(state, 1).total, 19);
});

test('the last active player gets every action', () => {
  const { state, events } = play(rig(['n1a', 'n2a', 'n3a', 'n5a', 'halt1']).state, HIT, STAY, STAY, HIT);
  assert.deepEqual(types(events).slice(-5), ['draw', 'actionDrawn', 'give', 'halt', 'roundEnd']);
  assert.ok(events.some(e => e.type === 'give' && e.from === 0 && e.to === 0 && e.card === 'halt1'));
  assert.equal(state.players[0].status, 'halted');
  assert.deepEqual(state.players.map(p => p.total), [6, 2, 3]);
});

/* ---------- the deck running out ---------- */

test('an empty deck reshuffles the discard pile', () => {
  let { state } = rig(['n1a', 'n2a', 'n3a']);
  state.discard = state.deck.filter(c => B.CARDS[c].kind === 'num' && B.CARDS[c].value > 6); state.deck = state.deck.filter(c => !state.discard.includes(c));
  const kept = state.deck; state.deck = []; state.table = kept; // park the rest so only the discard can come back
  const n = state.discard.length;
  const { state: s, events } = play(state, HIT);
  assert.deepEqual(events[0], { type: 'reshuffle', count: n });
  assert.equal(s.discard.length, 0);
  assert.equal(s.deck.length, n - 1);
  assert.equal(allCards(s).length, 94);
});

test('deck and discard both empty: the round ends and everyone still in banks', () => {
  let { state } = rig(['n1a', 'n2a', 'n3a']);
  state.table = state.deck; state.deck = [];
  const { state: s, events } = play(state, HIT);
  assert.deepEqual(types(events), ['roundEnd']);
  assert.deepEqual(s.players.map(p => p.total), [1, 2, 3]);
  assert.deepEqual(B.pending(s), { type: 'nextRound' });
});

/* ---------- game end ---------- */

test('200 ends the game; the highest total wins', () => {
  let { state } = rig(['n5a', 'n1a', 'n2a']);
  state.players[0].total = 195; state.players[1].total = 190;
  const { state: s, events } = play(state, STAY, STAY, STAY);
  assert.deepEqual(events.at(-1), { type: 'gameOver', winner: 0, totals: [200, 191, 2] });
  assert.deepEqual(B.pending(s), { type: 'gameOver', winner: 0 });
  assert.throws(() => B.act(s, NEXT), /Illegal/);
});

test('a tie at the top plays another round, until it is broken', () => {
  let { state } = rig(['n5a', 'n4a', 'n2a']);
  state.players[0].total = 195; state.players[1].total = 196;
  let r = play(state, STAY, STAY, STAY);
  assert.deepEqual(r.state.players.map(p => p.total), [200, 200, 2]);
  assert.ok(!r.events.some(e => e.type === 'gameOver'));
  assert.deepEqual(B.pending(r.state), { type: 'nextRound' });
  state = r.state;
  const rnd = B.seeded(5);
  for (let k = 0; k < 500 && B.pending(state).type !== 'gameOver'; k++) state = B.act(state, B.botAction(state, rnd)).state;
  const totals = state.players.map(p => p.total), w = B.pending(state).winner;
  assert.equal(totals.filter(t => t === totals[w]).length, 1);
  assert.equal(totals[w], Math.max(...totals));
});

/* ---------- the contract ---------- */

test('illegal actions throw', () => {
  const g = B.newGame({ players: PLAYERS, seed: 2 });
  assert.throws(() => B.act(g, HIT), /Illegal/);
  assert.throws(() => B.act(g, { type: 'dance' }), /Illegal/);
  assert.throws(() => B.act(g, null), /Illegal/);
  const { state } = rig(['halt1', 'n1a', 'n2a']);
  assert.throws(() => B.act(state, HIT), /waiting for target/);
  assert.throws(() => B.act(state, to(7)), /target must be/);
  assert.throws(() => B.act(state, NEXT), /Illegal/);
  const turn = B.act(state, to(1)).state;
  assert.throws(() => B.act(turn, to(1)), /waiting for turn/);
  assert.throws(() => B.newGame({ players: [PLAYERS[0]] }), /2 players/);
});

test('act never changes its input', () => {
  const { state } = rig(['n1a', 'n2a', 'n3a', 'triple1', 'n4a', 'halt1', 'n5a']);
  const before = JSON.stringify(state);
  let s = state;
  for (const a of [HIT, to(1), to(2)]) { const snap = JSON.stringify(s); s = B.act(s, a).state; assert.notEqual(JSON.stringify(s), snap); }
  assert.equal(JSON.stringify(state), before);
});

test('state survives a JSON round trip mid-game and plays on the same', () => {
  let state = B.act(B.newGame({ players: PLAYERS, seed: 11 }), NEXT).state;
  const ra = B.seeded(4);
  for (let k = 0; k < 15; k++) state = B.act(state, B.botAction(state, ra)).state;
  let a = state, b = JSON.parse(JSON.stringify(state));
  const r1 = B.seeded(8), r2 = B.seeded(8);
  for (let k = 0; k < 2000 && B.pending(a).type !== 'gameOver'; k++) {
    const x = B.act(a, B.botAction(a, r1)), y = B.act(b, B.botAction(b, r2));
    assert.deepEqual(x.events, y.events);
    a = x.state; b = y.state;
  }
  assert.deepEqual(a, b);
  assert.equal(B.pending(a).type, 'gameOver');
});

/* ---------- odds, the coach and the bots ---------- */

test('bust chance counts unseen cards that match your numbers; an Extra Life makes it 0', () => {
  const { state } = rig(['n5a', 'n1a', 'n2a']);
  const fives = state.deck.filter(c => B.CARDS[c].value === 5 && B.CARDS[c].kind === 'num').length;
  assert.equal(fives, 4);
  assert.equal(B.bustChance(state, 0), 4 / state.deck.length);
  assert.equal(B.bustChance(state, 1), 0, 'no 1s left');
  state.players[0].hand.life = 'life1';
  assert.equal(B.bustChance(state, 0), 0);
});

test('the coach gives advice and a plain reason', () => {
  let { state } = rig(['n5a', 'n1a', 'n2a']);
  let h = B.hint(state, 0);
  assert.equal(h.advice, 'hit');
  assert.match(h.reason, /^4 of 91 unseen cards match your numbers: 4% to bust for \d+ more points on average, so hitting beats banking 5\.$/);
  give(state, 0, ['n12a', 'n11a', 'n10a', 'n9a', 'n8a']); // 50 points, six numbers
  h = B.hint(state, 0);
  assert.ok(h.bustChance > 0.3);
  assert.match(h.reason, /Blip 7, \+15/);
  state.players[0].total = 160;
  h = B.hint(state, 0);
  assert.equal(h.advice, 'stay');
  assert.match(h.reason, /past 200/);
  assert.equal(B.hint(state, 9), null);
});

test('bots name three styles and always make a legal move', () => {
  assert.deepEqual(Object.keys(B.BOTS), ['careful', 'steady', 'bold']);
  for (const s of Object.values(B.BOTS)) assert.ok(s.name && s.blurb);
  assert.ok(B.BOTS.careful.maxRisk < B.BOTS.steady.maxRisk && B.BOTS.steady.maxRisk < B.BOTS.bold.maxRisk);
  const { state } = rig(['halt1', 'n1a', 'n2a']);
  const a = B.botAction(state, B.seeded(1));
  assert.equal(a.type, 'target');
  assert.ok(B.pending(state).options.includes(a.target));
});

test('bots never read the deck order, only what is left in it', () => {
  const rnd = B.seeded(3);
  let state = B.act(B.newGame({ players: PLAYERS, seed: 21 }), NEXT).state;
  for (let k = 0; k < 200 && B.pending(state).type !== 'gameOver'; k++) {
    const mixed = structuredClone(state); B.shuffle(mixed.deck, B.seeded(k));
    const s1 = rnd(), a = B.botAction(state, B.seeded(s1 * 1e9)), b = B.botAction(mixed, B.seeded(s1 * 1e9));
    assert.deepEqual(a, b);
    state = B.act(state, a).state;
  }
});

test('a careful bot stays sooner than a bold one', () => {
  let { state } = rig(['n1a', 'n2a', 'n3a']);
  give(state, 0, ['n12a', 'n11a']); // 24 points, about a 1 in 4 chance to bust
  state.players[0].bot = true;
  const pick = style => { state.players[0].style = style; return B.botAction(state, () => 0.5).type; };
  assert.equal(pick('careful'), 'stay');
  assert.equal(pick('bold'), 'hit');
});

test('the coach pushes when a rival is about to pass 200', () => {
  const { state } = rig(['n10a', 'n12a', 'n2a']);
  give(state, 0, ['n11a', 'n9a', 'n8a']); // a big, risky hand
  state.players[1].total = 190;           // seat 1 banks 12 -> 202
  const h = B.hint(state, 0);
  assert.equal(h.advice, 'hit');
  assert.match(h.reason, /rival is about to pass 200, so staying cannot win\.$/);
});

test('a Halt set aside during a Triple is dropped when its drawer busts in a later Triple', () => {
  let { state } = play(rig(['n2a', 'n3a', 'n5a', 'triple1', 'triple2', 'halt1', 'n4a', 'n2b', 'n9a']).state, HIT, to(0));
  assert.deepEqual(B.pending(state), { type: 'target', player: 0, card: 'triple2', options: [0, 1, 2] });
  const { state: s, events } = play(state, to(0));
  assert.ok(events.some(e => e.type === 'bust' && e.player === 0 && e.card === 'n2b'));
  assert.ok(!events.some(e => e.card === 'halt1'), 'no prompt or give for the Halt');
  assert.ok(s.table.includes('halt1'));
  assert.deepEqual(B.pending(s), { type: 'turn', player: 1, canStay: true });
  assert.equal(allCards(s).length, 94);
});

test('a used Extra Life and its duplicate can come back in a mid-round reshuffle', () => {
  let { state } = play(rig(['life1', 'n3a', 'n4a', 'n5a', 'n5b']).state, HIT, STAY, STAY, HIT);
  assert.deepEqual(state.discard, ['life1', 'n5b']);
  state.table.push(...state.deck); state.deck = []; // park the deck so only the discard can come back
  const { state: s, events } = play(state, HIT);
  assert.deepEqual(events[0], { type: 'reshuffle', count: 2 });
  assert.ok(['life1', 'n5b'].includes(events[1].card));
});

test('the coach says stay with an Extra Life when staying wins', () => {
  let { state } = rig(['life1', 'n3a', 'n4a', 'n9a']);
  give(state, 0, ['n12a', 'n11a']);
  state.players[0].total = 180; // 180 + 23 = 203, ahead of everyone
  let h = B.hint(state, 0);
  assert.equal(h.advice, 'stay');
  assert.match(h.reason, /^Your Extra Life .* past 200, in the lead\.$/);
  state.players[0].total = 10;
  h = B.hint(state, 0);
  assert.equal(h.advice, 'hit');
  assert.match(h.reason, /^Your Extra Life cancels a duplicate/);
});
