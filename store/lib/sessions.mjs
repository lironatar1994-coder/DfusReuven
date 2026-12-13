import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

/* Admin sign-in that a phone keeps: after the login page, the browser holds a random key in an HttpOnly cookie and
   the server keeps only its SHA-256, with who signed in, from what device and when it was last used. A key unused for
   90 days runs out; signing out removes it. Stored in DATA_DIR/admin-sessions.json (never in the backup). */

export const SESSION_COOKIE = 'dr_admin';
const DAYS = 90, MAX = 50;
const hash = key => crypto.createHash('sha256').update(key).digest('hex');

export function cookieValue(header, name = SESSION_COOKIE) {
  for (const part of String(header || '').split(';')) { const [k, ...v] = part.trim().split('='); if (k === name) return v.join('='); }
  return '';
}

export function createSessions(folder, {now = () => Date.now()} = {}) {
  const filename = path.join(folder, 'admin-sessions.json');
  let book = fs.existsSync(filename) ? JSON.parse(fs.readFileSync(filename, 'utf8')) : {};
  const write = () => { const tmp = `${filename}.tmp`; fs.writeFileSync(tmp, JSON.stringify(book, null, 1), {mode: 0o600}); fs.renameSync(tmp, filename); };
  const prune = () => { const limit = now() - DAYS * 864e5; for (const [k, s] of Object.entries(book)) if (s.lastSeen < limit) delete book[k]; };
  return {
    maxAge: DAYS * 86400,
    // a new key for a user who just typed the right password; the oldest go when there are too many
    open(user, device = '') {
      prune();
      const key = crypto.randomBytes(32).toString('hex'), at = now();
      book[hash(key)] = {user, device: String(device).slice(0, 60), createdAt: at, lastSeen: at};
      const keys = Object.keys(book).sort((a, b) => book[b].lastSeen - book[a].lastSeen);
      for (const k of keys.slice(MAX)) delete book[k];
      write();
      return key;
    },
    // the user a cookie belongs to, or '' ; its last use is written at most once an hour
    check(key) {
      if (typeof key !== 'string' || !/^[0-9a-f]{64}$/.test(key)) return '';
      const s = book[hash(key)];
      if (!s || s.lastSeen < now() - DAYS * 864e5) return '';
      if (now() - s.lastSeen > 3600e3) { s.lastSeen = now(); write(); }
      return s.user;
    },
    close(key) { if (typeof key === 'string' && book[hash(key)]) { delete book[hash(key)]; write(); } },
    // a person taken off the team, or their password reset: every device of theirs signs in again
    closeUser(user) { const before = Object.keys(book).length; for (const [k, s] of Object.entries(book)) if (s.user === user) delete book[k]; if (Object.keys(book).length !== before) write(); },
    // signed-in devices per person
    byUser() { prune(); const out = {}; for (const s of Object.values(book)) out[s.user] = (out[s.user] || 0) + 1; return out; },
    closeAll() { book = {}; write(); },
    get count() { prune(); return Object.keys(book).length; },
  };
}
