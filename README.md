# Blip 7

[![CI](https://github.com/SeveralHerr/blip-7/actions/workflows/ci.yml/badge.svg)](https://github.com/SeveralHerr/blip-7/actions/workflows/ci.yml)

A push-your-luck card game against two or three bots, with a pixel-art, CRT-style look, a synth soundtrack and real card sounds. The whole game is one HTML file, built on the same base as [Bolitaire](https://github.com/SeveralHerr/bolitaire) and [Bahjong](https://github.com/SeveralHerr/bahjong).

**[Play Blip 7 in your browser](https://severalherr.github.io/blip-7/)**

<p>
  <img src="docs/desktop.jpg" width="848" alt="A round of Blip 7 on your turn: you hold 3, 7, 8, 12, +8 and x2, and three bots each have three or four number cards in front of them">
</p>

## Play

Each round, take cards one at a time and stop before you draw a number you already hold.

- **Hit** takes the next card. **Stay** banks what you have and sits out the rest of the round.
- **Bust:** draw a number you already hold and you score nothing this round.
- **Blip 7:** hold seven different numbers and the round ends at once, with 15 bonus points for you.
- Your round score is the sum of your numbers (doubled by x2), plus any + cards, plus the Blip 7 bonus.
- The first to 200 points after a round ends the game, and the highest total wins. A tie at the top plays one more round.

The deck has 94 cards: one 0, then twelve 12s, eleven 11s, and so on down to one 1, plus these:

| Card | Classic name | What it does |
| --- | --- | --- |
| **Halt** | Freeze | Give it to any player still in: they stop at once and bank their points. |
| **Triple** | Flip Three | Give it to any player still in: they take the next three cards, one by one. |
| **Extra Life** | Second Chance | Keep it: it cancels your next duplicate instead of busting you. You can hold only one. |
| **+2 to +10** | Modifiers | Added to your round score. They never bust you. |
| **x2** | x2 | Doubles the sum of your numbers (not the + cards or the bonus). |
| **Blip 7** | Flip 7 | Seven different numbers: +15 and the round ends. |

### Learning the game

The table shows only what you'd see at a real one: the cards, the deck, the discard pile and the totals. The rules teach themselves as you play:

- **First-time tips:** the first time you meet each card or event, a short note explains it. **Reset tips** in Options shows them again.
- **How to play** (from the title screen and Options, or **?**) shows every card with its classic name.
- **Round summary:** each player's score adds up line by line: numbers, x2, + cards, bonus.
- **Last round** in Options (or **R**) shows the last round's scores and what happened in it.
- **Bots:** three players with their own styles, from careful to bold. They count cards like a player could and never see the deck.

**Keyboard:** **H** or Space to hit, **S** or Enter to stay, **1** to **4** to pick who gets an action card, **O** for Options.

**Options** has volume sliders for the music and the sounds, a **Normal** or **Fast** bot speed, all saved between visits, and a **Full screen** button in a browser tab. Your game is saved as you play and continues when you come back.

To install it as an app, open the link and:

- **Android (Chrome):** tap the menu, then **Install app**.
- **iPhone (Safari):** tap **Share**, then **Add to Home Screen**.

**Options** also has an **Install app** button once your browser allows it. Once installed it opens full screen and works offline. You can also download the game from the latest release and open it in a browser.

## Develop

```sh
npm ci
npm run test:rules               # rules, sim and build tests (no browser)
npx playwright install chromium
npm test                         # everything, including play, layout and app tests in Chromium
npm run build                    # writes dist/
npm run icons                    # regenerates the app icons in icons/
npm run screens                  # retakes docs/desktop.jpg (the Screenshots workflow does this too)
npm run listen                   # builds the game and opens it (add `-- kenney` for the CC0 sounds)
npm run publish:pages            # puts the built game online (needs the local sounds, see scripts/publish.mjs)
npm run sounds                   # re-embeds the sound effects from the local Kenney library (needs ffmpeg)
```

The rules live in `engine.js` (deck, deal, hit and stay, action cards, scoring and bots), deterministic for a given seed. `index.html` is the game screen; the build inlines `engine.js` into it.

To make a release, bump `version` in `package.json` and push to `main` (or push a tag such as `v1.0.1`).

## Credits

Blip 7 plays like [Flip 7](https://theop.games/) by The Op; the name, card names and look are its own. The card faces are drawn in code for this game. All sound effects in this repo are by Kenney ([kenney.nl](https://kenney.nl)), released under [CC0](https://creativecommons.org/publicdomain/zero/1.0/): card and chip sounds from [Casino Audio](https://kenney.nl/assets/casino-audio), and the game sounds from Kenney's Interface Sounds, Impact Sounds, Music Jingles and New Platformer Pack ([all packs](https://kenney.nl/assets)). They're trimmed, tuned to the music's key, saved as mono MP3 and embedded in `index.html` by `scripts/sounds.mjs`. A build may swap in sounds from the [Sonniss GDC bundles](https://sonniss.com/gameaudiogdc) ([list](SOUND_CREDITS.md)); their licence lets a game use them but not hand them out, so the files aren't in this repo. The music is synthesized in the browser.
