// Licensed sounds (Sonniss GDC bundles) for the built game. Their licence lets the game ship them but not hand
// out the files, so they live in local-audio/, which git ignores, and only `npm run build` on a PC that has
// them mixes them into dist/. Without that folder (a fresh clone, CI) the build keeps the Kenney CC0 sounds.
//   FFMPEG=path/to/ffmpeg node scripts/local-sounds.mjs     (local-audio/*.wav -> local-audio/snd.json)
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { encode } from './sounds.mjs';

export const PACK = 'local-audio/snd.json';
// name -> [file in local-audio/, { at, max, semis }]; `at` picks one card or chip out of a longer recording.
// A group named here (place, chip...) replaces every Kenney take of that group.
export const LOCAL = {
  place_1: ['felt-deal.wav', { at: .42, max: .3 }], place_2: ['dealing.wav', { at: 1.17, max: .24 }],
  place_3: ['dealing.wav', { at: 1.95, max: .24 }], place_4: ['dealing.wav', { at: 2.6, max: .2 }],
  place_5: ['dealing.wav', { at: 3.26, max: .22 }],
  snap: ['card-flip.wav'], deal: ['pick-up-cards.wav'], shuffle: ['riffle.wav'], start: ['deck-tap.wav', { at: 1.1, max: .9 }],
  chip_1: ['chip-on-stack.wav', { max: .3 }], chip_2: ['chips-drop.wav', { at: .54, max: .22 }], chip_3: ['chips-drop.wav', { at: 1.44, max: .15 }],
  bank: ['chips-drop.wav', { at: .12, max: .6 }], payout: ['chips-drop.wav', { max: 1.9 }],
  tick: ['backgammon-piece.wav'], ui: ['ui-press.wav'], no: ['deny.wav', { semis: -1.9, max: .5 }],
  fresh: ['marimba-note.wav', { semis: -15, max: .7 }], bonus: ['combo-succeed.wav'], action: ['kalimba-up.wav', { semis: -1.1 }],
  life: ['guitar-gliss-up.wav', { semis: 1, max: 1.6 }], bust: ['marimba-gliss-down.wav', { semis: 2, max: 1.3 }],
  freeze: ['ice-smash.wav', { max: .8 }], frost: ['ice-buff.wav', { max: 1.3 }],
  sparkle: ['twinkle.wav', { semis: 2.4, max: 1.5 }], lose: ['failure-ensemble.wav', { semis: -.9 }],
};

const group = k => k.replace(/_\d+$/, '');
export const readPack = () => (existsSync(PACK) ? JSON.parse(readFileSync(PACK, 'utf8')) : null);

/** The page with the pack's sounds in place of the Kenney ones of the same group. */
export function overlay(html, pack) {
  const re = /(const SND=\{\r?\n)([\s\S]*?)(\r?\n\};)/, m = html.match(re);
  if (!m) throw new Error('index.html has no SND block');
  for (const [k, v] of Object.entries(pack)) if (!/^\w+$/.test(k) || !/^[A-Za-z0-9+/=]+$/.test(v)) throw new Error(`bad sound in ${PACK}: ${k}`);
  const kenney = [...m[2].matchAll(/^\s*(\w+):'([^']+)',?\s*$/gm)].map(x => [x[1], x[2]]);
  const mine = new Set(Object.keys(pack).map(group)), known = new Set(kenney.map(([k]) => group(k)));
  for (const g of mine) if (!known.has(g)) throw new Error(`${PACK}: the game has no sound called ${g}`);
  const all = [...kenney.filter(([k]) => !mine.has(group(k))), ...Object.entries(pack)];
  return html.replace(re, () => m[1] + all.map(([k, v]) => `  ${k}:'${v}',`).join('\n') + m[3]);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const pack = Object.fromEntries(Object.entries(LOCAL).map(([k, [f, o]]) => [k, encode(`local-audio/${f}`, o).toString('base64')]));
  writeFileSync(PACK, JSON.stringify(pack));
  console.log(`${PACK}: ${Object.keys(pack).length} sounds, ${Math.round(JSON.stringify(pack).length / 1024)} KB`);
}
