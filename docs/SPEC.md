# Blip 7: spec and contract

Blip 7 is a push-your-luck card game for one person against 2 or 3 bots, in one HTML file, on the
same base and look as Bolitaire (`../Bolitaire`) and Bahjong (`../bahjong`): pixel/CRT look,
`Jersey 10` + `Silkscreen` fonts, chunky buttons with a drop edge, a synth soundtrack and synth
sound effects, Kenney Casino Audio CC0 card sounds, PWA (install, offline), saved game, Options with
music/sound volume, full screen and Install app. The rules follow Flip 7 (The Op, 2024), with our
own name, card names, card faces and look. The owner is learning the rules, so teaching is a
first-class feature.

## Owner decisions (binding, 2026-12-17 interview)

- Game: Flip 7 rules. Name **Blip 7**. Repo `SeveralHerr/blip-7` (renamed by the owner), branch `main`.
- Players: the owner vs 2 or 3 bots on one device (pick on the title screen; default 3 bots).
- Tests: same as the siblings: `node --test` engine tests (rules, deck, scoring, bots, sim), plus
  Playwright play / layout / options / app tests in Chromium. Not TDD-first. Gate: `npm test`.
- Reuse (owner, mid-build): copy as much as possible from Bolitaire and Bahjong rather than
  re-invent: README voice and structure, animated background, Bolitaire's card style, CRT effect,
  menus, Options, sounds, music. Copy-and-adapt their blocks literally.
- Ship: full sibling setup (CI, GitHub Pages, release workflow, screenshots workflow, PWA), pushed to `main`.

## Orchestrator judgement decisions

- Our own card names, to keep our own identity (the help screen says which classic name each is):
  - Freeze -> **Halt** (target stops, banks points).
  - Flip Three -> **Triple** (target takes the next three cards).
  - Second Chance -> **Extra Life** (cancels one duplicate).
  - "Flip 7" bonus -> **Blip 7** (seven different numbers: +15, round ends).
- Card faces drawn in code (SVG/CSS), no copied art. README credits "plays like Flip 7".
- Win: after a round's scores are added, if anyone has 200+ the game ends; highest total wins.
  A tie at the top plays one more round (everyone), repeated until broken.
- The +15 bonus is not doubled by x2. x2 doubles the number-card sum only.
- Deck runs out: shuffle the discard pile (cards from earlier rounds) into a new deck. If deck and
  discard are both empty, the round ends and everyone still in banks their points.
- Validation Loop: the game is one `index.html`, so polish lanes cannot have disjoint paths: one
  agent runs the 3 rounds in sequence.

## Simplify pass (owner 2026-12-17: "Not a fan of the UI, please simplify"; details are orchestrator judgement)

Target: as calm as Bolitaire/Bahjong. One place for each piece of information; the cards carry the game.
- Header: two boxes, like the siblings: **Your total** and **Goal 200 / leader**. Drop "This round" and "Round".
- Seats: name, total and this round's points on one line, a status sticker only when not in. Drop the style
  subtitle, the 7-pip meter, per-card bust tags, bot thinking bubbles, the dealer chip text clutter
  (keep a small chip). Bots' cards smaller; your hand is the hero.
- Middle strip: deck, discard and ONE message line. No risk bar, no stats row.
- **No coach, no odds anywhere** (owner: "Would a player actually know the bust percentages? Make it like
  the real game."). The table shows only what a player at a real table sees: cards, piles, totals. Remove
  the coach line, its Options toggle, the "Coach pick" tag in the target picker, and every bust %. Teaching
  stays rules-only: first-time tips and How to play. Bots still decide from card counts internally (a
  player could count cards too) but never show numbers. Engine `hint()` and its tests go.
- Footer: Hit, Stay, Options. Recap moves into Options.
- Keep: first-time tips (short, one at a time), How to play, round summary (plain table), animations,
  sounds, keyboard. Juice stays on the cards (fly, flip, bust shake, Blip 7 confetti), not on chrome.
- Sounds (owner, same day): synthesized SFX replaced by CC0 sounds from the sound MCP; music kept.
  CC0 only: the repo is public and sounds are embedded, and purchased audio is never committed.
- Sounds, round 2 (owner, 2026-12-21; music kept): real cards and clay chips, plucked strings for small
  moments, steel drum for big ones, all in the music's key (E minor / G major). A card slides, then taps
  when it lands; each new number climbs one step of a scale; a second copy taps in silence for a beat.
  Bots' cards are quieter than yours. Sounds are levelled alike (sharp clicks a little lower), so `SVOL` is the whole mix.
- Sonniss sounds (owner, 2026-12-21): wanted in the game. The files stay in `local-audio/` (git-ignored) and
  `npm run build` mixes them into `dist/` on a PC that has them; the repo and CI keep the Kenney set.
  Win, Blip 7, stay, turn, tip, the bust thud and the card slide stay Kenney. Online since 2026-12-22 (owner: "Ship it"):
  `npm run publish:pages` puts the finished game on the `gh-pages` branch from that PC. There is no Pages workflow,
  because CI would put the Kenney set online; downloads made by the release workflow have the Kenney set.

## Rules (the engine must implement exactly this)

Deck, 94 cards:
- Numbers (79): one `0`, and N copies of N for N = 1..12.
- Actions (9): 3 Halt, 3 Triple, 3 Extra Life.
- Modifiers (6): +2, +4, +6, +8, +10, x2 (one each).

Round:
1. Dealer deals one card face up to each player, starting left of the dealer, dealer last. An action
   dealt is resolved at once (dealing pauses), then dealing continues. A player whose round already
   ended (halted, busted) is skipped by the rest of the deal.
2. Turns go round from the left of the dealer. On your turn, if still in, you **Hit** (take the top
   card) or **Stay** (bank). You must hit if you hold no cards at all. Then play passes on.
3. **Bust**: a number card equal to one you hold. You score 0 this round and are out. If you hold an
   Extra Life, it is spent instead: discard it and the duplicate, and you stay in.
4. **Blip 7**: the moment you hold 7 different numbers the round ends for everyone: you get +15.
   Modifiers and actions do not count toward the 7.
5. Action cards: whoever draws one chooses any active player (themselves included) to get it.
   - **Halt**: the target stays at once and banks.
   - **Triple**: the target takes the next 3 cards one at a time. It stops early on bust or Blip 7.
     A Halt or Triple drawn during it waits until the 3 are done, then is resolved (the drawer picks
     a target again) unless the drawer busted. An Extra Life drawn during it is kept at once.
     Nested Triples resolve the same way (after the current one).
   - **Extra Life**: you may hold only one. A second must go to another active player without one;
     if nobody qualifies it is discarded. (So its "target" choice is limited to: self if you have
     none, else active players without one.)
   Only one active player left: every action goes to that player.
6. The round ends when nobody is active (all stayed, halted or busted) or on a Blip 7.
7. Score per player not busted: `sum(numbers)`, doubled if holding x2, `+` modifier values, `+15` if
   Blip 7. Busted: 0. All cards go to the discard. Extra Lives are discarded unused.
8. Dealer moves one seat left. Game end per the decision above.

## Engine contract (`engine.js`, UMD like Bahjong: `root.Blip7 = {...}`, also `module.exports`)

Pure, deterministic given a seed, no DOM. State is plain JSON (saved to localStorage as-is).

```js
Blip7.CARDS            // describe: card -> {kind:'num'|'action'|'mod', value, name}
Blip7.newDeck()        // 94 card ids, unshuffled
Blip7.seeded(seed)     // PRNG () => [0,1), same as Bahjong's
Blip7.newGame({ players:[{name, bot:false}|{name, bot:true, style}], seed }) -> state
Blip7.pending(state)   // the one decision awaited now:
                       //   {type:'turn', player}                    hit or stay
                       //   {type:'target', player, card, options}   who gets this action card
                       //   {type:'nextRound'} | {type:'gameOver', winner}
Blip7.act(state, action) -> { state, events }   // action: {type:'hit'|'stay'|'target', target?}|{type:'nextRound'}
                       // never mutates its input; throws on an illegal action
Blip7.botAction(state, rnd) -> action           // for the pending decision of a bot player
Blip7.bustChance(state, player)                 // P(next card busts), counting unseen cards, Extra Life = 0
Blip7.roundScore(state, player) -> {numbers, doubled, mods, bonus, total, busted}
```

As built (engine lane, binding over the sketch above):
- `newGame` does not deal: it returns round 0 with pending `{type:'nextRound'}`; `act({type:'nextRound'})` deals.
- Test seams: `newGame({deck, dealer})`; top card is `deck[0]`; default dealer is the last seat.
- `pending` turn is `{type:'turn', player, canStay}`.
- A target prompt appears only with 2+ options; one option resolves itself and emits `give`.
- Spent actions / used Extra Lives go to `table`, which joins the discard at the next round.
  Card count deck + discard + table + hands + stack = 94 at every step (sim gate).
- Bots: `careful` Mossy, `steady` Juniper, `bold` Rocket. Sim gate: each style wins 0.6-1.5x a fair
  share, and busts per round go careful < steady < bold. `hint()` is removed (no coach); bots use a
  private `hitOdds` built on the exported `bustChance`.

Card ids are stable strings: `n0`, `n1a`.. (number + copy letter), `halt1..3`, `triple1..3`,
`life1..3`, `p2 p4 p6 p8 p10`, `x2`.

Player state: `{name, bot, style, total, hand:{nums:[], mods:[], life:null|id}, status:'in'|'stayed'|'halted'|'busted'|'blip7', roundPoints}`.

Events (UI animates them in order, each self-describing):
`deal`, `draw{player, card}`, `actionDrawn{player, card}`, `give{from, to, card}`, `halt{player}`,
`tripleStart{player}`, `tripleEnd{player}`, `lifeUsed{player, card, dup}`, `lifeDiscarded{card}`,
`bust{player, card}`, `stay{player}`, `blip7{player}`, `reshuffle{count}`,
`roundEnd{scores:[{player, ...roundScore}], totals}`, `gameOver{winner, totals}`.

Bots: three styles with names and personalities (e.g. careful, steady, bold). Decision from
bust chance vs points at risk; target choices sensible (Halt a leader or bank self when risky,
Triple an opponent with many numbers, Extra Life per rules). Bots never see the deck order.

## Teaching (Impress the User)

- Coach line on every human turn: bust chance %, what you'd bank, advice, why (toggleable).
- First-time explanations: the first time each card kind / event happens, a short toast explains it.
- How to play screen (from title and Options), with each card shown and the classic name mapping.
- Round summary: per-player score breakdown (numbers, x2, mods, +15) with count-up.

## Files and owners (fan-out lanes, disjoint)

- Engine lane: `engine.js`, `tests/engine.test.mjs`, `tests/sim.test.mjs`.
- UI lane: `index.html`, `tests/play.test.mjs`, `tests/layout.test.mjs`, `tests/options.test.mjs`, `tests/sounds.test.mjs`.
- Meta lane: `package.json`, `package-lock.json`, `sw.js`, `manifest.webmanifest`, `scripts/*`,
  `.github/workflows/*`, `icons/*`, `README.md`, `tests/app.test.mjs`, `tests/build.test.mjs`.
- Orchestrator: `docs/SPEC.md`, `CLAUDE.md`, commits.
