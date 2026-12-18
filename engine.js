// Blip 7's rules (plays like Flip 7): the deck, dealing, hitting and staying, busts, the action
// cards (Halt, Triple, Extra Life), modifiers, scoring, the coach and the bots. No page code here,
// so the tests can run it in Node. It is a plain script: the page loads it with <script src>, the
// build inlines it, the tests import it.
//
// State is plain JSON (saved to localStorage as-is) and `act` never changes its input. The deck's
// top card is deck[0]. Spent Halt and Triple cards stay in front of the players on `table` and join
// the discard pile when the next round starts. A used Extra Life, the duplicate it cancelled and an
// Extra Life nobody can take are discarded at once (as the rulebook says), so a mid-round reshuffle
// can bring them back.
// Card conservation: deck + discard + table + every hand = 94 cards, always.
(function (root) {
'use strict';

const WIN = 200, BONUS = 15, SEVEN = 7;
const LOOKAHEAD = 1.5;
const ACTION_NAMES = { halt: 'Halt', triple: 'Triple', life: 'Extra Life' };

/* ---------- cards ----------
   Ids: n0, then N copies of N with a copy letter (n1a, n2a n2b, ... n12a..n12l), halt1-3,
   triple1-3, life1-3, the modifiers p2 p4 p6 p8 p10 and x2. */
function newDeck() {
  const d = ['n0'];
  for (let n = 1; n <= 12; n++) for (let c = 0; c < n; c++) d.push(`n${n}${'abcdefghijkl'[c]}`);
  for (const a of ['halt', 'triple', 'life']) for (let i = 1; i <= 3; i++) d.push(a + i);
  d.push('p2', 'p4', 'p6', 'p8', 'p10', 'x2');
  return d;
}
function describe(id) {
  if (id[0] === 'n') { const v = parseInt(id.slice(1), 10); return { kind: 'num', value: v, name: String(v) }; }
  if (id === 'x2') return { kind: 'mod', value: 2, name: 'x2', times: true };
  if (id[0] === 'p') { const v = +id.slice(1); return { kind: 'mod', value: v, name: '+' + v }; }
  const a = id.replace(/\d+$/, '');
  return { kind: 'action', value: a, name: ACTION_NAMES[a] };
}
const CARDS = {};
for (const id of newDeck()) CARDS[id] = describe(id);
const kindOf = id => CARDS[id].value; // the action of an action card: 'halt' | 'triple' | 'life'

/* ---------- random numbers (stored in the state so saves replay exactly) ---------- */
function shuffle(a, rnd = Math.random) { for (let i = a.length - 1; i > 0; i--) { const j = rnd() * (i + 1) | 0; [a[i], a[j]] = [a[j], a[i]]; } return a; }
// A small seeded random number generator (mulberry32), the same as Bahjong's.
function seeded(seed) { let s = seed >>> 0; return () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
// The same generator, one step at a time, with its counter kept in state.rng.
function rand(st) { const s = st.rng = (st.rng + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }

/* ---------- small helpers ---------- */
const emptyHand = () => ({ nums: [], mods: [], life: null });
const handCards = h => [...h.nums, ...h.mods, ...(h.life ? [h.life] : [])];
const active = st => st.players.map((p, i) => p.status === 'in' ? i : -1).filter(i => i >= 0);
const numValues = p => p.hand.nums.map(c => CARDS[c].value);
// What a player can still be dealt from: the deck, or the discard pile it would be reshuffled from.
// Bots and the coach only count it (public: every other card has been seen), never read its order.
const unseen = st => st.deck.length ? st.deck : st.discard;

/* ---------- a new game ----------
   players: [{name, bot:false} | {name, bot:true, style:'careful'|'steady'|'bold'}].
   Test seam: `deck` gives the exact deck order (deck[0] is drawn first) instead of a seeded shuffle;
   `dealer` picks the first round's dealer (default: the last seat, so seat 0 plays first).
   The game starts before round 1: pending is {type:'nextRound'}, and act({type:'nextRound'}) deals,
   so the page gets the deal's events. */
function newGame({ players, seed = 1, deck, dealer } = {}) {
  if (!Array.isArray(players) || players.length < 2) throw new Error('Blip 7 needs at least 2 players');
  const st = {
    rng: seed >>> 0, round: 0, dealer: dealer ?? players.length - 1, turn: 0, dealt: 0, ended: false,
    deck: [], discard: [], table: [], stack: [], pending: { type: 'nextRound' }, winner: null,
    players: players.map(p => ({
      name: p.name, bot: !!p.bot, style: p.bot ? (p.style || 'steady') : null,
      total: 0, hand: emptyHand(), status: 'in', roundPoints: 0,
    })),
  };
  st.deck = deck ? deck.slice() : shuffle(newDeck(), () => rand(st));
  return st;
}

/* ---------- the round machine ----------
   st.stack holds the work still to do, top last: {t:'turns'} (the turn loop, always at the bottom),
   {t:'deal'}, {t:'advance'} (pass the turn on after a hit), {t:'triple', player, left, queued}
   and {t:'choose', player, card} (who gets an action card). run() works until a decision is due. */
function startRound(st, ev) {
  for (const p of st.players) { st.discard.push(...handCards(p.hand)); p.hand = emptyHand(); p.status = 'in'; p.roundPoints = 0; }
  st.discard.push(...st.table); st.table = [];
  if (st.round > 0) st.dealer = (st.dealer + 1) % st.players.length;
  st.round++; st.ended = false; st.dealt = 0;
  st.turn = (st.dealer + 1) % st.players.length;
  st.stack = [{ t: 'turns' }, { t: 'deal' }];
  ev.push({ type: 'deal', dealer: st.dealer, round: st.round });
}

function run(st, ev) {
  const n = st.players.length;
  for (;;) {
    if (st.ended || !active(st).length) return endRound(st, ev);
    const task = st.stack[st.stack.length - 1];
    if (task.t === 'choose') {
      // A Halt or Triple set aside during a Triple is dropped if its drawer has since busted.
      if (kindOf(task.card) !== 'life' && st.players[task.player].status === 'busted') { st.stack.pop(); st.table.push(task.card); continue; }
      const options = targets(st, task.player, task.card);
      if (options.length > 1) { st.pending = { type: 'target', player: task.player, card: task.card, options }; return; }
      st.stack.pop(); resolve(st, ev, task.player, task.card, options[0]);
    } else if (task.t === 'deal') {
      if (st.dealt >= n) { st.stack.pop(); continue; }
      const p = (st.dealer + 1 + st.dealt++) % n;
      if (st.players[p].status === 'in') drawFor(st, ev, p, { deal: true });
    } else if (task.t === 'triple') {
      const pl = st.players[task.player];
      if (task.left > 0 && pl.status === 'in') { task.left--; drawFor(st, ev, task.player, { triple: task }); continue; }
      st.stack.pop(); ev.push({ type: 'tripleEnd', player: task.player });
      // Actions drawn during the Triple are resolved now, first drawn first, unless the drawer busted.
      if (pl.status === 'in') for (const c of task.queued.slice().reverse()) st.stack.push({ t: 'choose', player: task.player, card: c });
      else st.table.push(...task.queued);
    } else if (task.t === 'advance') {
      st.stack.pop(); st.turn = (st.turn + 1) % n;
    } else { // turns
      const p = st.turn;
      if (st.players[p].status !== 'in') { st.turn = (p + 1) % n; continue; }
      st.pending = { type: 'turn', player: p, canStay: handCards(st.players[p].hand).length > 0 };
      return;
    }
  }
}

// Who may get an action card the player drew. One active player left: it goes to them.
function targets(st, from, card) {
  const act = active(st);
  if (kindOf(card) !== 'life') return act;
  if (!st.players[from].hand.life && st.players[from].status === 'in') return [from];
  return act.filter(i => i !== from && !st.players[i].hand.life); // empty: it is discarded
}

function resolve(st, ev, from, card, to) {
  if (to === undefined) { st.discard.push(card); ev.push({ type: 'lifeDiscarded', card }); return; }
  ev.push({ type: 'give', from, to, card });
  const k = kindOf(card);
  if (k === 'life') { st.players[to].hand.life = card; return; }
  st.table.push(card);
  if (k === 'halt') { st.players[to].status = 'halted'; ev.push({ type: 'halt', player: to }); return; }
  ev.push({ type: 'tripleStart', player: to });
  st.stack.push({ t: 'triple', player: to, left: 3, queued: [] });
}

function takeTop(st, ev) {
  if (!st.deck.length) {
    if (!st.discard.length) return null;
    st.deck = shuffle(st.discard, () => rand(st)); st.discard = [];
    ev.push({ type: 'reshuffle', count: st.deck.length });
  }
  return st.deck.shift();
}

// Player p takes the top card (dealt, hit or during a Triple) and it takes effect.
function drawFor(st, ev, p, ctx) {
  const card = takeTop(st, ev);
  if (card == null) { st.ended = true; return; } // deck and discard both empty: the round ends
  const c = CARDS[card], pl = st.players[p], h = pl.hand;
  ev.push(Object.assign({ type: 'draw', player: p, card }, ctx.deal && { deal: true }, ctx.triple && { triple: true }));
  if (c.kind === 'mod') { h.mods.push(card); return; }
  if (c.kind === 'action') {
    const queued = !!ctx.triple && c.value !== 'life'; // Halt/Triple wait for the Triple to finish
    ev.push({ type: 'actionDrawn', player: p, card, queued });
    if (queued) ctx.triple.queued.push(card); else st.stack.push({ t: 'choose', player: p, card });
    return;
  }
  if (numValues(pl).includes(c.value)) {
    if (h.life) { ev.push({ type: 'lifeUsed', player: p, card: h.life, dup: card }); st.discard.push(h.life, card); h.life = null; return; }
    h.nums.push(card); pl.status = 'busted'; ev.push({ type: 'bust', player: p, card });
    return;
  }
  h.nums.push(card);
  if (h.nums.length === SEVEN) { pl.status = 'blip7'; st.ended = true; ev.push({ type: 'blip7', player: p }); }
}

function endRound(st, ev) {
  for (const t of st.stack) { // actions still waiting when the round stopped go to the table
    if (t.t === 'choose') st.table.push(t.card);
    if (t.t === 'triple') st.table.push(...t.queued);
  }
  st.stack = []; st.ended = true;
  for (const p of st.players) if (p.status === 'in') p.status = 'stayed'; // everyone still in banks
  const scores = st.players.map((p, i) => ({ player: i, ...roundScore(st, i) }));
  st.players.forEach((p, i) => { p.roundPoints = scores[i].total; p.total += p.roundPoints; });
  const totals = st.players.map(p => p.total);
  ev.push({ type: 'roundEnd', scores, totals });
  const top = Math.max(...totals), leaders = totals.map((t, i) => t === top ? i : -1).filter(i => i >= 0);
  if (top >= WIN && leaders.length === 1) { // a tie at the top plays another round
    st.winner = leaders[0]; st.pending = { type: 'gameOver', winner: st.winner };
    ev.push({ type: 'gameOver', winner: st.winner, totals });
    return;
  }
  st.pending = { type: 'nextRound' };
}

/* ---------- the public moves ---------- */
const pending = st => st.pending;

function act(state, action) {
  const st = structuredClone(state), ev = [], pd = st.pending, type = action && action.type;
  const illegal = why => { throw new Error(`Illegal action ${JSON.stringify(action)}: ${why}`); };
  if (type === 'nextRound') {
    if (pd.type !== 'nextRound') illegal(`waiting for ${pd.type}`);
    startRound(st, ev);
  } else if (type === 'hit' || type === 'stay') {
    if (pd.type !== 'turn') illegal(`waiting for ${pd.type}`);
    if (type === 'stay') {
      if (!pd.canStay) illegal('you must hit while you hold no cards');
      st.players[pd.player].status = 'stayed'; ev.push({ type: 'stay', player: pd.player });
    } else {
      st.stack.push({ t: 'advance' }); drawFor(st, ev, pd.player, {});
    }
  } else if (type === 'target') {
    if (pd.type !== 'target') illegal(`waiting for ${pd.type}`);
    if (!pd.options.includes(action.target)) illegal(`target must be one of ${pd.options}`);
    st.stack.pop(); resolve(st, ev, pd.player, pd.card, action.target);
  } else illegal('unknown action');
  run(st, ev);
  return { state: st, events: ev };
}

/* ---------- scoring, odds and the coach ---------- */
function roundScore(st, i) {
  const p = st.players[i], h = p.hand;
  const numbers = h.nums.reduce((s, c) => s + CARDS[c].value, 0);
  const doubled = h.mods.includes('x2');
  const mods = h.mods.reduce((s, c) => s + (CARDS[c].times ? 0 : CARDS[c].value), 0);
  const bonus = p.status === 'blip7' ? BONUS : 0, busted = p.status === 'busted';
  return { numbers, doubled, mods, bonus, total: busted ? 0 : numbers * (doubled ? 2 : 1) + mods + bonus, busted };
}

// The best total any rival would have if the round ended now.
const rivalBest = (st, me) => Math.max(...st.players.map((q, j) => j === me ? -1 : q.total + roundScore(st, j).total));

// The chance the next card busts the player, from the count of cards not yet seen.
function bustChance(st, i) {
  const p = st.players[i], pool = unseen(st);
  if (p.status !== 'in' || p.hand.life || !pool.length) return 0;
  const have = new Set(numValues(p));
  return pool.filter(c => CARDS[c].kind === 'num' && have.has(CARDS[c].value)).length / pool.length;
}

// The coach: should this player hit, and why, in one plain sentence.
// expected = the average points a hit adds when it does not bust (a new seventh number counts +15).
function hint(st, i) {
  const p = st.players[i];
  if (!p || p.status !== 'in') return null;
  const pool = unseen(st), sc = roundScore(st, i), bank = sc.total, have = new Set(numValues(p));
  let bad = 0, gain = 0, safe = 0;
  for (const c of pool) {
    const d = CARDS[c];
    if (d.kind === 'num' && have.has(d.value)) { if (!p.hand.life) { bad++; continue; } safe++; continue; }
    safe++;
    if (d.kind === 'num') gain += d.value * (sc.doubled ? 2 : 1) + (have.size === SEVEN - 1 ? BONUS : 0);
    else if (d.kind === 'mod') gain += d.times ? (sc.doubled ? 0 : sc.numbers) : d.value;
  }
  const chance = pool.length ? bad / pool.length : 0, expected = safe ? gain / safe : 0;
  const pct = Math.round(chance * 100), more = Math.round(expected);
  const base = { bustChance: chance, expected, bank };
  if (!handCards(p.hand).length) return { ...base, advice: 'hit', reason: 'You hold no cards yet, so you must hit, and nothing can bust you.' };
  const sevenNote = have.size === SEVEN - 1 ? ' (any new number is a Blip 7, +15)' : '';
  const odds = p.hand.life
    ? `Your Extra Life cancels a duplicate, so a hit cannot bust you and adds ${more} points on average`
    : `${bad} of ${pool.length} unseen cards match your numbers: ${pct}% to bust for ${more} more points on average${sevenNote}`;
  const mine = p.total + bank, threat = rivalBest(st, i);
  if (mine >= WIN && mine > threat) return { ...base, advice: 'stay', reason: `${odds}, but staying banks ${bank} and takes you to ${mine}, past ${WIN}, in the lead.` };
  if (p.hand.life) return { ...base, advice: 'hit', reason: `${odds}.` };
  if (threat >= WIN && mine <= threat) return { ...base, advice: 'hit', reason: `${odds}, but a rival is about to pass ${WIN}, so staying cannot win.` };
  // A safe hit also keeps the chance to hit again, so the gain weighs LOOKAHEAD times (measured:
  // a coach follower then wins a fair share against the three bots, 20% -> 25% of 4-player games).
  const worth = (1 - chance) * expected * LOOKAHEAD - chance * bank > 0;
  return { ...base, advice: worth ? 'hit' : 'stay', reason: worth ? `${odds}, so hitting beats banking ${bank}.` : `${odds}, so stay and bank ${bank}.` };
}

/* ---------- bots ----------
   They read only what a player at the table could: hands, totals and the count of unseen cards. */
const BOTS = {
  careful: { name: 'Mossy', blurb: 'A cautious tortoise: banks early, hates a bust.', appetite: 0.7, maxRisk: 0.2 },
  steady: { name: 'Juniper', blurb: 'Plays the odds, one card at a time.', appetite: 1, maxRisk: 0.32 },
  bold: { name: 'Rocket', blurb: 'Chases every Blip 7 and grins at the risk.', appetite: 1.6, maxRisk: 0.5 },
};
const styleOf = (st, i) => BOTS[st.players[i].style] || BOTS.steady;
const argBest = (list, score) => list.reduce((b, i) => score(i) > score(b) ? i : b);

function botHits(st, me, rnd) {
  const pd = st.pending, style = styleOf(st, me), h = hint(st, me), p = st.players[me];
  if (!pd.canStay) return true;
  const mine = p.total + h.bank, threat = rivalBest(st, me);
  if (mine >= WIN && mine > threat) return false;            // staying wins the game
  if (threat >= WIN && mine <= threat) return h.bustChance < 0.9; // someone is about to win: push
  const appetite = style.appetite * (0.9 + 0.2 * rnd());
  return h.bustChance <= style.maxRisk && (1 - h.bustChance) * h.expected * appetite > h.bustChance * h.bank;
}

function botTarget(st, me, rnd) {
  const pd = st.pending, opts = pd.options, others = opts.filter(i => i !== me), style = styleOf(st, me);
  if (!others.length) return opts[0];
  const bank = i => roundScore(st, i).total, jitter = () => rnd() * 1e-3;
  const k = kindOf(pd.card);
  if (k === 'halt') {
    // Bank our own points when the next card is risky, else freeze the leader while their round is small.
    if (opts.includes(me) && bank(me) >= 10 && bustChance(st, me) >= style.maxRisk * 0.8) return me;
    return argBest(others, i => st.players[i].total - 2 * bank(i) + jitter());
  }
  if (k === 'triple') {
    if (style === BOTS.bold && opts.includes(me) && bustChance(st, me) <= 0.1 && st.players[me].hand.nums.length >= 3) return me;
    return argBest(others, i => bustChance(st, i) * (bank(i) + 5) + st.players[i].total * 0.01 + jitter());
  }
  return argBest(others, i => -(st.players[i].total + bank(i)) + jitter()); // an Extra Life to whoever trails
}

// The bot's move for whatever is pending (works for any seat, so tests can autoplay).
function botAction(st, rnd = Math.random) {
  const pd = st.pending;
  if (pd.type === 'nextRound') return { type: 'nextRound' };
  if (pd.type === 'turn') return { type: botHits(st, pd.player, rnd) ? 'hit' : 'stay' };
  if (pd.type === 'target') return { type: 'target', target: botTarget(st, pd.player, rnd) };
  return null;
}

const api = { WIN, BONUS, CARDS, BOTS, newDeck, describe, seeded, shuffle, newGame, pending, act, botAction, bustChance, roundScore, hint, handCards, active };
root.Blip7 = api;
if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
