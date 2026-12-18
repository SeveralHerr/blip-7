// Draws the app icons in icons/ as pixel art: a Bahjong tile with a red 中 on a jade swirl.
// Plain Node, no browser needed. Run: node scripts/icons.mjs
import { writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';

const hex = h => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const ZHONG = ['...#...', '#######', '#..#..#', '#..#..#', '#######', '...#...', '...#...'];

// One icon as a grid of colours, `n` pixels square, with the tile in the middle.
function art(n) {
  const px = Array.from({ length: n }, () => Array(n).fill(null));
  const c = (n - 1) / 2;
  const bands = ['#0f2523', '#17403a', '#1f8a5e', '#17403a', '#d99023', '#17403a'];
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const dx = x - c * 0.7, dy = y - c * 0.75, r = Math.hypot(dx, dy), a = Math.atan2(dy, dx);
    px[y][x] = bands[Math.floor(r / 3.2 + a * 0.6 + 12) % bands.length];
    if ((y % 2) && px[y][x] !== '#d99023') px[y][x] = shade(px[y][x]); // scan lines
  }
  const set = (x, y, col) => { if (x >= 0 && y >= 0 && x < n && y < n) px[y][x] = col; };
  const box = (x0, y0, w, h, col) => { for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) set(x, y, col); };
  const o = Math.round((n - 32) / 2), X = 9 + o, Y = 5 + o, W = 13, H = 19;
  box(X + 2, Y + 3, W + 2, H + 2, '#081210');   // shadow
  box(X + 1, Y + 1, W + 2, H + 2, '#0f4a32');   // jade back
  box(X + 1, Y + 1, W + 1, H + 1, '#1f8a5e');
  box(X, Y, W + 1, H + 1, '#d8c9a2');           // bone layer
  box(X, Y, W, H, '#f4ecd9');                   // face
  for (const [x, y] of [[X, Y], [X + W - 1, Y], [X, Y + H - 1], [X + W - 1, Y + H - 1]]) set(x, y, '#d8c9a2');
  ZHONG.forEach((row, y) => [...row].forEach((ch, x) => { if (ch === '#') set(X + 3 + x, Y + 6 + y, '#e8423f'); }));
  return px;
}
function shade(h) { const [r, g, b] = hex(h); return '#' + [r, g, b].map(v => Math.round(v * 0.85).toString(16).padStart(2, '0')).join(''); }

function png(px, size) {
  const n = px.length, raw = Buffer.alloc((size * 3 + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (size * 3 + 1)] = 0;
    for (let x = 0; x < size; x++) {
      const [r, g, b] = hex(px[Math.floor(y * n / size)][Math.floor(x * n / size)]);
      const i = y * (size * 3 + 1) + 1 + x * 3; raw[i] = r; raw[i + 1] = g; raw[i + 2] = b;
    }
  }
  const crcT = Array.from({ length: 256 }, (_, k) => { let c = k; for (let j = 0; j < 8; j++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = buf => { let c = 0xffffffff; for (const b of buf) c = crcT[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const cr = Buffer.alloc(4); cr.writeUInt32BE(crc(td)); return Buffer.concat([len, td, cr]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

const out = [
  ['icons/icon-192.png', 192, 32],
  ['icons/icon-512.png', 512, 32],
  ['icons/icon-maskable-512.png', 512, 40], // more background, so the tile sits in the maskable safe zone
  ['icons/apple-touch-icon.png', 180, 32],
];
for (const [path, size, grid] of out) { writeFileSync(path, png(art(grid), size)); console.log(path); }
