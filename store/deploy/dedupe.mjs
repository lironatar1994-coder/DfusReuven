#!/usr/bin/env node
/* Each release keeps the live folder it replaced, for rollback (/root/DfusReuven-live.rollback-<release>), and most
   files are the same from one release to the next. A file identical to the one at the same place in the release before
   becomes a hard link to it: every copy stays whole and readable, and the disk holds the content once.
   release.sh runs it after each release (the newest copy against the one before); --all does every copy. */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const ROOT = process.env.ROLLBACK_ROOT || '/root';
const dirs = fs.readdirSync(ROOT).filter(n => /^DfusReuven-live\.rollback-\d{8}-\d{6}$/.test(n)).sort().map(n => path.join(ROOT, n));
const pairs = process.argv.includes('--all') ? dirs.slice(1).map((d, i) => [dirs[i], d]) : dirs.length > 1 ? [[dirs.at(-2), dirs.at(-1)]] : [];
const hash = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
let saved = 0, linked = 0;
for (const [older, newer] of pairs) {
  for (const rel of fs.readdirSync(newer, {recursive: true})) {
    const a = path.join(older, rel), b = path.join(newer, rel);
    let sa, sb;
    try { sa = fs.lstatSync(a); sb = fs.lstatSync(b); } catch { continue; }
    if (!sa.isFile() || !sb.isFile() || sa.ino === sb.ino || sa.dev !== sb.dev || sa.size !== sb.size || hash(a) !== hash(b)) continue;
    const tmp = `${b}.dedupe-${process.pid}`;
    fs.linkSync(a, tmp);
    fs.renameSync(tmp, b);
    saved += sb.size; linked++;
  }
}
console.log(`${new Date().toISOString()} ${pairs.length} copies checked, ${linked} files linked, ${(saved / 1e6).toFixed(0)} MB freed`);
