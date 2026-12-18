# Blip 7

[![CI](https://github.com/SeveralHerr/blip-7/actions/workflows/ci.yml/badge.svg)](https://github.com/SeveralHerr/blip-7/actions/workflows/ci.yml)

A push-your-luck card game against two or three bots, with a pixel-art, CRT-style look, a synth soundtrack and real card sounds. The whole game is one HTML file, built on the same base as [Bolitaire](https://github.com/SeveralHerr/bolitaire) and [Bahjong](https://github.com/SeveralHerr/bahjong).

**[Play Blip 7 in your browser](https://severalherr.github.io/blip-7/)**

<p>
  <img src="docs/desktop.jpg" width="848" alt="A round of Blip 7 part way through, with you and three bots holding number cards">
</p>
<p>
  <img src="docs/phone-portrait.jpg" width="200" alt="A round on a phone held upright, with the coach line under your hand">
  <img src="docs/title.jpg" width="200" alt="The title screen, with the choice of two or three bots">
  <img src="docs/phone-landscape.jpg" width="430" alt="A round on a phone held sideways">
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

Blip 7 is made for learning as you play:

- **Coach:** on your turn a line shows your chance of busting on the next card (counting the cards still unseen), what you'd bank if you stayed, and what it would do, with the reason. Turn it off in Options when you don't need it.
- **First-time tips:** the first time you meet each card or event, a short note explains it.
- **How to play** (from the title screen and Options) shows every card with its classic name.
- **Round summary:** each player's score adds up line by line: numbers, x2, + cards, bonus.
- **Bots:** three players with their own styles, from careful to bold. They play by the odds and never see the deck.

**Options** has volume sliders for the music and the sounds, saved between visits, and a **Full screen** button in a browser tab. Your game is saved as you play and continues when you come back.

To install it as an app, open the link and:

- **Android (Chrome):** tap the menu, then **Install app**.
- **iPhone (Safari):** tap **Share**, then **Add to Home Screen**.

**Options** also has an **Install app** button once your browser allows it. Once installed it opens full screen and works offline. You can also download the game from the latest release and open it in a browser.

## Develop

```sh
npm ci
npm run test:rules               # rules, bots, simulated games, sounds and build (no browser)
npx playwright install chromium
npm test                         # everything, including play, layout and app tests in Chromium
npm run build                    # writes dist/
npm run icons                    # regenerates the app icons in icons/
npm run screens                  # retakes the screenshots in docs/ (the Screenshots workflow does this too)
```

The rules live in `engine.js` (deck, deal, hit and stay, action cards, scoring, bust odds, coach and bots), deterministic for a given seed. `index.html` is the game screen; the build inlines `engine.js` into it.

To make a release, bump `version` in `package.json` and push to `main` (or push a tag such as `v1.0.1`).

## Credits

Blip 7 plays like [Flip 7](https://theop.games/) by The Op; the name, card names and look are its own. The card faces are drawn in code for this game. The card and chip sounds come from [Casino Audio](https://kenney.nl/assets/casino-audio) by Kenney ([kenney.nl](https://kenney.nl)), released under [CC0](https://creativecommons.org/publicdomain/zero/1.0/). They're trimmed, saved as mono MP3 and embedded in `index.html`. The music and the other sound effects are synthesized in the browser.
