// Checks how licensed sounds (Sonniss) reach the built game, and that none of them can reach this public repo.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { LOCAL, overlay, readPack } from '../scripts/local-sounds.mjs';

const html = readFileSync('index.html', 'utf8').replace(/\r\n/g, '\n');
const keys = h => [...h.match(/const SND=\{\n([\s\S]*?)\n\};/)[1].matchAll(/^\s*(\w+):'/gm)].map(m => m[1]);
const group = k => k.replace(/_\d+$/, '');

test('a pack replaces whole groups, keeps the rest and changes nothing else', () => {
  const out = overlay(html, { place_1: 'AAAA', bust: 'BBBB' });
  assert.deepEqual(keys(out).filter(k => group(k) === 'place'), ['place_1'], 'the Kenney takes are gone');
  assert.ok(out.includes("  bust:'BBBB',"));
  assert.deepEqual([...new Set(keys(out).map(group))].sort(), [...new Set(keys(html).map(group))].sort());
  const rest = h => h.replace(/const SND=\{\n[\s\S]*?\n\};/, '');
  assert.equal(rest(out), rest(html));
});

test('a pack cannot add unknown sounds or break out of its string', () => {
  assert.throws(() => overlay(html, { nosuch: 'AAAA' }), /no sound called nosuch/);
  assert.throws(() => overlay(html, { bust: "A';alert(1);'" }), /bad sound/);
});

test('every licensed sound has a place in the game', () => {
  const known = new Set(keys(html).map(group));
  for (const k of Object.keys(LOCAL)) assert.ok(known.has(group(k)), k);
});

test('licensed sounds stay out of the public repo', () => {
  assert.equal(execFileSync('git', ['ls-files', 'local-audio'], { encoding: 'utf8' }), '', 'local-audio/ is tracked');
  assert.equal(execFileSync('git', ['check-ignore', 'local-audio/x.wav', 'dist/index.html'], { encoding: 'utf8' }).trim().split(/\r?\n/).length, 2);
  for (const [k, v] of Object.entries(readPack() ?? {})) assert.ok(!html.includes(v), `${k} is in index.html`);
});

test('no workflow deploys the site: CI has no licensed sounds and would put the Kenney set online', () => {
  for (const f of readdirSync('.github/workflows')) assert.doesNotMatch(readFileSync(`.github/workflows/${f}`, 'utf8'), /deploy-pages|gh-pages/, f);
});
