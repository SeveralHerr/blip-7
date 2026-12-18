// Bot-vs-bot games over many seeds: every game ends, the rules' invariants hold after every move,
// and each bot style wins a fair share. Prints average rounds per game and the Blip 7 rate.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import '../engine.js';

const B = globalThis.Blip7;
const STYLES = Object.keys(B.BOTS);
const FULL = B.newDeck().sort().join();

// Every card the state holds: deck, discard, table, hands, and actions waiting on the stack.
function cardsOf(st) {
  const waiting = st.stack.flatMap(t => t.t === 'choose' ? [t.card] : t.t === 'triple' ? t.queued : []);
  return [...st.deck, ...st.discard, ...st.table, ...waiting, ...st.players.flatMap(p => B.handCards(p.hand))];
}

function check(st, prevTotals, where) {
  const cards = cardsOf(st);
  assert.equal(cards.length, 94, `${where}: card count`);
  assert.equal(new Set(cards).size, 94, `${where}: no card twice`);
  st.players.forEach((p, i) => {
    const vals = p.hand.nums.map(c => B.CARDS[c].value);
    if (p.status !== 'busted') assert.equal(new Set(vals).size, vals.length, `${where}: seat ${i} holds a duplicate`);
    else assert.equal(new Set(vals).size, vals.length - 1, `${where}: a bust holds exactly one duplicate`);
    assert.ok(vals.length <= 8);
    assert.ok(p.hand.life === null || B.CARDS[p.hand.life].value === 'life', `${where}: one Extra Life slot`);
    assert.ok(p.hand.mods.every(c => B.CARDS[c].kind === 'mod'));
    assert.ok(p.total >= prevTotals[i], `${where}: totals only grow`);
  });
}

function simulate(seed, n) {
  const players = Array.from({ length: n }, (_, i) => {
    const style = STYLES[(seed + i) % STYLES.length];
    return { name: B.BOTS[style].name, bot: true, style };
  });
  let st = B.newGame({ players, seed });
  const rnd = B.seeded(seed * 7919 + 1);
  let rounds = 0, blips = 0, steps = 0, totals = st.players.map(p => p.total);
  while (B.pending(st).type !== 'gameOver') {
    assert.ok(++steps < 20000, `seed ${seed}: game ends`);
    const a = B.botAction(st, rnd), pd = B.pending(st);
    if (pd.type === 'target') assert.ok(pd.options.includes(a.target) && pd.options.length > 1);
    const { state, events } = B.act(st, a);
    for (const e of events) { if (e.type === 'roundEnd') rounds++; if (e.type === 'blip7') blips++; }
    check(state, totals, `seed ${seed} step ${steps}`);
    totals = state.players.map(p => p.total);
    st = state;
  }
  assert.equal(cardsOf(st).sort().join(), FULL);
  const w = st.winner, top = Math.max(...totals);
  assert.ok(top >= B.WIN && totals[w] === top && totals.filter(t => t === top).length === 1);
  return { winner: players[w].style, rounds, blips };
}

for (const n of [3, 4]) {
  test(`${n} bots: 1000 games end, invariants hold, every style wins its share`, t => {
    const wins = Object.fromEntries(STYLES.map(s => [s, 0])), seats = Object.fromEntries(STYLES.map(s => [s, 0]));
    let rounds = 0, blips = 0, games = 1000;
    for (let seed = 1; seed <= games; seed++) {
      const r = simulate(seed, n);
      wins[r.winner]++; rounds += r.rounds; blips += r.blips;
      for (let i = 0; i < n; i++) seats[STYLES[(seed + i) % STYLES.length]]++;
    }
    const share = Object.fromEntries(STYLES.map(s => [s, wins[s] / seats[s] * n])); // 1 = a fair share
    t.diagnostic(`${n} players: wins ${JSON.stringify(wins)}, share vs fair ${JSON.stringify(Object.fromEntries(Object.entries(share).map(([k, v]) => [k, +v.toFixed(2)])))}`);
    t.diagnostic(`${n} players: ${(rounds / games).toFixed(2)} rounds per game, Blip 7 in ${(100 * blips / rounds).toFixed(1)}% of rounds`);
    for (const s of STYLES) assert.ok(share[s] > 0.5, `${s} wins a reasonable share (${share[s].toFixed(2)} of fair)`);
    assert.ok(rounds / games > 3 && rounds / games < 20, 'games last a sensible number of rounds');
    assert.ok(blips > 0, 'Blip 7 happens');
  });
}

test('a player who follows the coach holds their own against the bots', t => {
  let wins = 0, games = 500;
  for (let seed = 1; seed <= games; seed++) {
    const players = [{ name: 'You', bot: false }, ...STYLES.map(style => ({ name: B.BOTS[style].name, bot: true, style }))];
    let st = B.newGame({ players, seed: seed + 50000 });
    const rnd = B.seeded(seed);
    while (B.pending(st).type !== 'gameOver') {
      const pd = B.pending(st);
      const a = pd.type === 'turn' && pd.player === 0 ? { type: B.hint(st, 0).advice } : B.botAction(st, rnd);
      st = B.act(st, a).state;
    }
    if (st.winner === 0) wins++;
  }
  t.diagnostic(`coach follower won ${wins} of ${games} four-player games (fair share ${games / 4})`);
  assert.ok(wins > games / 4 * 0.85, "the coach plays at least about as well as a bot");
});
