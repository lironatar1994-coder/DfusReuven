#!/usr/bin/env node
/* Every night at 03:30 (cron, installed by release.sh): a copy of all the site's data (orders, prices, suppliers,
   product photos, settings, the old site's requests) in /root/dfus-reuven-snapshots/<day>.tar.gz; the last 14 are
   kept. The suppliers' database is copied with VACUUM INTO, so it is whole even while the site writes to it.
   Each copy is checked as soon as it is made (verify()); a bad one rings the shop's phones.
   To bring one back: stop the app, unpack it over /var/lib/dfus-reuven, start the app. */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {DatabaseSync} from 'node:sqlite';
import {createPush} from '../lib/webpush.mjs';

const DATA = process.env.DATA_DIR || '/var/lib/dfus-reuven/store', QUOTES = process.env.LEGACY_QUOTE_DIR || '/var/lib/dfus-reuven/quotes';
const OUT = process.env.SNAPSHOT_DIR || '/root/dfus-reuven-snapshots', KEEP = 14;
const day = new Date().toLocaleDateString('en-CA', {timeZone: 'Asia/Jerusalem'});
fs.mkdirSync(OUT, {recursive: true, mode: 0o700});
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dr-snapshot-'));
try {
  const store = path.join(tmp, 'store');
  fs.cpSync(DATA, store, {recursive: true, filter: src => !/\.(?:tmp|db-journal|db-wal|db-shm)$/.test(src)});
  const db = path.join(DATA, 'suppliers.db'), copy = path.join(store, 'suppliers.db');
  if (fs.existsSync(db)) {
    fs.rmSync(copy, {force: true});
    const source = new DatabaseSync(db, {readOnly: true});
    try { source.exec(`VACUUM INTO '${copy.replace(/'/g, "''")}'`); } finally { source.close(); }
  }
  if (fs.existsSync(QUOTES)) fs.cpSync(QUOTES, path.join(tmp, 'quotes'), {recursive: true});
  const file = path.join(OUT, `${day}.tar.gz`);
  execFileSync('tar', ['-czf', file, '-C', tmp, 'store', ...(fs.existsSync(QUOTES) ? ['quotes'] : [])]);
  fs.chmodSync(file, 0o600);
  const old = fs.readdirSync(OUT).filter(f => /^\d{4}-\d{2}-\d{2}\.tar\.gz$/.test(f)).sort().slice(0, -KEEP);
  for (const f of old) fs.rmSync(path.join(OUT, f));
  const problem = verify(file);
  console.log(`${new Date().toISOString()} ${file} ${(fs.statSync(file).size / 1e6).toFixed(1)} MB${old.length ? `, removed ${old.join(' ')}` : ''} · ${problem || 'checked: whole'}`);
  if (problem) await alert(problem);
} finally { fs.rmSync(tmp, {recursive: true, force: true}); }

/* The copy is opened right away, the way it would be on a bad day: it unpacks, store.json reads and holds the orders
   the site has now, the suppliers' database passes SQLite's integrity check. Anything else is the problem's name. */
function verify(file) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dr-verify-'));
  try {
    execFileSync('tar', ['-xzf', file, '-C', dir]);
    const read = f => JSON.parse(fs.readFileSync(f, 'utf8'));
    if (fs.existsSync(path.join(DATA, 'store.json'))) {
      const copy = path.join(dir, 'store', 'store.json');
      if (!fs.existsSync(copy)) return 'store.json חסר בגיבוי';
      const saved = Object.keys(read(copy).orders || {}).length, live = Object.keys(read(path.join(DATA, 'store.json')).orders || {}).length;
      if (saved < live - 3) return `בגיבוי ${saved} הזמנות ובאתר ${live}`;
    }
    const db = path.join(dir, 'store', 'suppliers.db');
    if (fs.existsSync(db)) { const d = new DatabaseSync(db, {readOnly: true}); try { const r = d.prepare('PRAGMA integrity_check').get(); if (Object.values(r)[0] !== 'ok') return 'מסד הספקים בגיבוי פגום'; } finally { d.close(); } }
    return '';
  } catch (error) { return `הגיבוי לא נפתח: ${error.message.slice(0, 80)}`; }
  finally { fs.rmSync(dir, {recursive: true, force: true}); }
}
// the shop's phones hear about a backup that did not check out (devices the admin registered; nothing new is made)
async function alert(problem) {
  if (!fs.existsSync(path.join(DATA, 'push.json'))) return;
  try { await createPush(DATA).notify({title: 'הגיבוי הלילי לא תקין', body: problem, url: '/admin/settings', tag: 'backup', kind: 'system'}); } catch (error) { console.log(`push failed: ${error.message}`); }
}
