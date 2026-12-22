// Puts the built game online: `npm run publish:pages`. GitHub Pages serves the gh-pages branch, which holds only
// the finished game. It runs on this PC because CI has no licensed sounds (see local-sounds.mjs) and would put the
// Kenney set online. `-- --dry` stops before the push.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { LOCAL, readPack } from './local-sounds.mjs';

const git = (args, env) => execFileSync('git', args, { encoding: 'utf8', env: { ...process.env, ...env } }).trim();
const stop = why => { console.error(`Not published: ${why}`); process.exit(1); };

const pack = readPack();
if (!pack || Object.keys(LOCAL).some(k => !pack[k])) stop('local-audio/snd.json is missing or old. Run `npm run sounds:local` first.');
if (git(['status', '--porcelain'])) stop('there are uncommitted changes.');
git(['fetch', '-q', 'origin']);
const head = git(['rev-parse', 'HEAD']);
if (head !== git(['rev-parse', 'origin/main'])) stop('HEAD is not origin/main. Push main first.');

execFileSync('node', ['scripts/build.mjs'], { stdio: 'inherit', env: { ...process.env, SOUNDS: '' } });
writeFileSync('dist/.nojekyll', '');
const dir = mkdtempSync(join(tmpdir(), 'blip7-pages-'));
try {
  // A throwaway index over dist/, so the checkout and its own index are never touched.
  const env = { GIT_INDEX_FILE: join(dir, 'index'), GIT_WORK_TREE: resolve('dist'), GIT_DIR: resolve(git(['rev-parse', '--git-dir'])) };
  git(['-c', 'core.autocrlf=false', 'add', '-A', '-f', '.'], env);
  const tree = git(['write-tree'], env);
  let parent = '';
  try { parent = git(['rev-parse', '--verify', '-q', 'origin/gh-pages']); } catch { /* first publish */ }
  if (parent && git(['rev-parse', `${parent}^{tree}`]) === tree) console.log('Already online: nothing changed.');
  else {
    const commit = git(['commit-tree', tree, ...(parent ? ['-p', parent] : []), '-m', `Blip 7 built from ${head.slice(0, 7)}`]);
    console.log(git(['ls-tree', '-r', '--name-only', commit]));
    if (process.argv.includes('--dry')) console.log(`Dry run: ${commit} not pushed.`);
    else { git(['push', '-q', 'origin', `${commit}:refs/heads/gh-pages`]); console.log(`Published ${commit.slice(0, 7)} to gh-pages; live in about a minute.`); }
  }
} finally { rmSync(dir, { recursive: true, force: true }); }
