// Re-encodes the sound effects from Kenney's CC0 packs and writes them into the SND block of index.html.
// Each source is decoded, tuned, cut, levelled and saved as a mono 64 kbps MP3 with no tags:
//   tuned   `semis` shifts the pitch so tuned sounds sit in the music's key (E minor / G major)
//   cut     starts 6 ms before the sound is really heard: several card sounds open with up to 0.4 s of
//           room hiss, which made the tap land long after the card. `max` caps the length with a fade
//   level   every sound's loudest 50 ms reaches the same level (sharp clicks stop a few dB short, to keep
//           their snap: see SQUEEZE), so SVOL in index.html is the whole mix
// A name ending in _1, _2... is one take of a sound the game picks at random (smp('place')).
// CC0 only: the repo is public, so purchased audio never goes in here.
//   KENNEY=D:/sound-mcp/sounds/kenney FFMPEG=path/to/ffmpeg node scripts/sounds.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = process.env.KENNEY ?? 'D:/sound-mcp/sounds/kenney';
const FFMPEG = process.env.FFMPEG ?? 'ffmpeg';
const CASINO = 'Audio/Casino Audio/Audio', UI = 'Audio/Interface Sounds/Audio', IMPACT = 'Audio/Impact Sounds/Audio';
const PIZZ = 'Audio/Music Jingles/Audio (Pizzicato)', STEEL = 'Audio/Music Jingles/Audio (Steeldrum)';
const PLATFORMER = '2D assets/New Platformer Pack/Sounds';
// name -> [pack folder, file, { semis, max }]: what each sound is for is in the comment index.html keeps above SND.
export const SOURCES = {
  slide_1: [CASINO, 'card-shove-1.ogg', { max: .3 }], slide_2: [CASINO, 'card-shove-2.ogg', { max: .3 }],
  slide_3: [CASINO, 'card-shove-3.ogg', { max: .3 }],
  place_1: [CASINO, 'card-place-1.ogg'], place_2: [CASINO, 'card-place-2.ogg'], place_3: [CASINO, 'card-place-3.ogg'],
  place_4: [CASINO, 'card-place-4.ogg'], place_5: [CASINO, 'card-slide-1.ogg'], place_6: [CASINO, 'card-slide-3.ogg'],
  snap: [CASINO, 'card-shove-4.ogg', { max: .4 }], deal: [CASINO, 'card-fan-1.ogg'],
  shuffle: [CASINO, 'card-shuffle.ogg', { max: 2.1 }], start: [CASINO, 'cards-pack-take-out-1.ogg'],
  chip_1: [CASINO, 'chips-stack-1.ogg'], chip_2: [CASINO, 'chips-stack-4.ogg'], chip_3: [CASINO, 'chips-stack-6.ogg'],
  tick: [CASINO, 'chips-stack-2.ogg'], ui: [CASINO, 'chip-lay-1.ogg'],
  bank: [CASINO, 'chips-handle-6.ogg'], payout: [CASINO, 'chips-handle-5.ogg'],
  fresh: [UI, 'pluck_001.ogg', { semis: -12 }], bonus: [PLATFORMER, 'sfx_coin.ogg'],
  tip: [UI, 'question_002.ogg'], turn: [UI, 'confirmation_001.ogg'], sparkle: [UI, 'confirmation_002.ogg'],
  action: [PIZZ, 'jingles-pizzicato_06.ogg'], stay: [PIZZ, 'jingles-pizzicato_07.ogg'],
  bust: [PIZZ, 'jingles-pizzicato_12.ogg'], thud: [IMPACT, 'impactSoft_heavy_001.ogg', { max: .4 }],
  freeze: [IMPACT, 'impactGlass_medium_002.ogg'], frost: [IMPACT, 'footstep_snow_000.ogg'],
  life: [STEEL, 'jingles-steel_08.ogg'], blip7: [STEEL, 'jingles-steel_01.ogg', { semis: -1.2 }],
  win: [STEEL, 'jingles-steel_05.ogg', { semis: 1.8 }], lose: [STEEL, 'jingles-steel_04.ogg', { semis: 1.8 }],
  no: [IMPACT, 'impactWood_light_000.ogg', { semis: -4 }],
};
const SR = 44100, LEVEL = -16, PEAK = -1, SQUEEZE = 5; // dBFS; a click may lose up to SQUEEZE dB of its peak to the limiter
const db = x => 10 ** (x / 20), ms = x => Math.round(x * SR / 1000);

const pcm = file => {
  const b = execFileSync(FFMPEG, ['-v', 'error', '-i', file, '-ac', '1', '-ar', `${SR}`, '-f', 'f32le', 'pipe:1'], { maxBuffer: 1 << 28 });
  return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + (b.length & ~3)));
};
const peakOf = x => x.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
function loudest(x) { // RMS of the loudest 50 ms
  const w = ms(50); let best = 0;
  for (let i = 0; i < x.length; i += w >> 1) { let e = 0; for (let k = i; k < Math.min(x.length, i + w); k++) e += x[k] ** 2; best = Math.max(best, e / w); }
  return Math.sqrt(best);
}
function cut(x, max) {
  const pk = peakOf(x), from = Math.max(0, x.findIndex(v => Math.abs(v) > pk * .1) - ms(6));
  let to = x.length; while (to > from && Math.abs(x[to - 1]) < pk * .006) to--;
  if (max) to = Math.min(to, from + ms(max * 1000));
  const y = x.slice(from, to), fin = ms(3), out = Math.min(y.length >> 1, ms(max ? max * 350 : 12));
  for (let i = 0; i < fin; i++) y[i] *= i / fin;
  for (let i = 0; i < out; i++) y[y.length - 1 - i] *= i / out;
  return y;
}
/** One source file as a finished MP3. `at` and `max` (seconds) pick a stretch of a longer recording. */
export function encode(path, { semis = 0, max, at = 0 } = {}) {
  const rate = 2 ** (semis / 12), x = cut(pcm(path).slice(ms(at * 1000), at ? ms((at + max * rate) * 1000) : undefined), max && max * rate);
  const gain = Math.min(db(LEVEL) / loudest(x), db(PEAK + SQUEEZE) / peakOf(x));
  const y = x.map(v => v * gain);
  // played at a higher sample rate = higher pitch..
  return execFileSync(FFMPEG, ['-v', 'error', '-f', 'f32le', '-ar', `${Math.round(SR * 2 ** (semis / 12))}`, '-ac', '1', '-i', 'pipe:0',
    '-af', `aresample=${SR},alimiter=limit=${db(PEAK).toFixed(3)}:attack=1:release=20:level=false:latency=true`, '-ar', `${SR}`, '-b:a', '64k',
    '-map_metadata', '-1', '-id3v2_version', '0', '-write_id3v1', '0', '-write_xing', '0', '-f', 'mp3', 'pipe:1'],
  { input: Buffer.from(y.buffer), maxBuffer: 1 << 24 });
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const lines = Object.entries(SOURCES).map(([k, s]) => `  ${k}:'${encode(join(ROOT, s[0], s[1]), s[2]).toString('base64')}',`);
  const html = readFileSync('index.html', 'utf8');
  const re = /const SND=\{\r?\n[\s\S]*?\r?\n\};/;
  if (!re.test(html)) throw new Error('index.html has no SND block');
  const eol = html.includes('\r\n') ? '\r\n' : '\n'; // keep the checkout's line endings
  writeFileSync('index.html', html.replace(re, () => `const SND={${eol}${lines.join(eol)}${eol}};`));
  for (const l of lines) console.log(l.slice(0, 12).trim(), Math.round(l.length * 0.75 / 1024 * 10) / 10, 'KB');
}
