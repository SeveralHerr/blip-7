// Draws the app icons in icons/ as pixel art: a fan of three chunky cards with a big 7 on the top
// card, on a purple swirl. Plain Node, no browser needed. Run: node scripts/icons.mjs
import { writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';

const hex = h => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const SEVEN = ['#########', '#########', '......###', '.....###.', '....###..', '...###...', '...###...', '..###....', '..###....', '..###....'];

// One icon as a grid of colours, `n` pixels square, with the cards in the middle.
function art(n) {
  const px = Array.from({ length: n }, () => Array(n).fill(null));
  const c = (n - 1) / 2;
  const bands = ['#151129', '#1d1838', '#2e2560', '#1d1838', '#e0457b', '#1d1838'];
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const dx = x - c * 0.7, dy = y - c * 0.75, r = Math.hypot(dx, dy), a = Math.atan2(dy, dx);
    px[y][x] = bands[Math.floor(r / 3.2 + a * 0.6 + 12) % bands.length];
    if ((y % 2) && px[y][x] !== '#e0457b') px[y][x] = shade(px[y][x]); // scan lines
  }
  const set = (x, y, col) => { if (x >= 0 && y >= 0 && x < n && y < n) px[y][x] = col; };
  const o = Math.round((n - 32) / 2);
  // A card turned by `deg` about (cx, cy): rasterised by testing each pixel centre.
  const card = (cx, cy, w, h, deg, edge, fill, shadow) => {
    const t = deg * Math.PI / 180, cs = Math.cos(t), sn = Math.sin(t);
    const inside = (x, y, pad) => {
      const u = (x - cx) * cs + (y - cy) * sn, v = -(x - cx) * sn + (y - cy) * cs;
      return Math.abs(u) <= w / 2 - pad && Math.abs(v) <= h / 2 - pad;
    };
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      if (shadow && inside(x - 1.5, y - 1.5, 0) && !inside(x, y, 0)) set(x, y, shadow);
    }
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      if (inside(x, y, 0)) set(x, y, inside(x, y, 1) ? fill(x, y) : edge);
    }
  };
  // The top card, upright; the two behind it fan out from a point below its middle, like a hand.
  const X = 16 + o, Y = 6 + o, W = 14, H = 19;
  const PX = X + W / 2 - 0.5, PY = Y + H + 7;
  const fan = deg => { const t = deg * Math.PI / 180, r = H / 2 + 7; return [PX + r * Math.sin(t), PY - r * Math.cos(t)]; };
  card(...fan(-40), 13, 18, -40, '#0b3b3a', (x, y) => ((x + y) % 4 < 2 ? '#2bb5a8' : '#1e8a80'), '#0a0818');
  card(...fan(-20), 13, 18, -20, '#6b3e0c', (x, y) => ((x - y + 64) % 4 < 2 ? '#f2b53c' : '#d18f22'), '#0a0818');
  const corners = [[X, Y], [X + W - 1, Y], [X, Y + H - 1], [X + W - 1, Y + H - 1]].map(([x, y]) => [x, y, px[y][x]]);
  for (let y = Y + 1; y < Y + H + 2; y++) for (let x = X + 1; x < X + W + 2; x++) set(x, y, '#0a0818'); // shadow
  for (let y = Y; y < Y + H; y++) for (let x = X; x < X + W; x++) set(x, y, '#2a1d3a');            // edge
  for (let y = Y + 1; y < Y + H - 1; y++) for (let x = X + 1; x < X + W - 1; x++) set(x, y, y < Y + H - 3 ? '#fbf3df' : '#e3d3b0');
  for (const [x, y, col] of corners) set(x, y, col); // rounded corners
  SEVEN.forEach((row, y) => [...row].forEach((ch, x) => {
    if (ch === '#') { set(X + 3 + x, Y + 5 + y, '#e0457b'); set(X + 3 + x, Y + 4 + y, '#e0457b'); }
  }));
  // shade the 7: darker bottom edge on each stroke
  SEVEN.forEach((row, y) => [...row].forEach((ch, x) => {
    const below = SEVEN[y + 1]?.[x];
    if (ch === '#' && below !== '#') set(X + 3 + x, Y + 5 + y, '#9c2453');
  }));
  // a little pip in the top-left corner
  set(X + 2, Y + 2, '#e0457b');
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
  ['icons/icon-maskable-512.png', 512, 44], // more background, so the cards sit in the maskable safe zone
  ['icons/apple-touch-icon.png', 180, 32],
];
for (const [path, size, grid] of out) { writeFileSync(path, png(art(grid), size)); console.log(path); }
