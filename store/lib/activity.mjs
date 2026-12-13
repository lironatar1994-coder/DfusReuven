import fs from 'node:fs';
import path from 'node:path';

/* Who did what in the admin: every change (a status, a payment, a price, a supplier job, a new order, a sign-in),
   with the person, the time and what it was about. DATA_DIR/activity.jsonl, one line per action; past 4 MB the
   older half is dropped. */
export function createActivity(folder, {now = () => new Date()} = {}) {
  const filename = path.join(folder, 'activity.jsonl');
  return {
    record({user, what, ref = ''}) {
      if (!what) return;
      fs.appendFileSync(filename, JSON.stringify({at: now().toISOString(), user: String(user || '').slice(0, 60), what: String(what).slice(0, 120), ref: String(ref || '').slice(0, 60)}) + '\n', {mode: 0o600});
      try { if (fs.statSync(filename).size > 4e6) { const lines = fs.readFileSync(filename, 'utf8').trim().split('\n'); fs.writeFileSync(filename, lines.slice(Math.floor(lines.length / 2)).join('\n') + '\n', {mode: 0o600}); } } catch { /* the next write tries again */ }
    },
    // the newest first; for one person when asked
    list({user = '', limit = 300} = {}) {
      if (!fs.existsSync(filename)) return [];
      const out = [];
      for (const line of fs.readFileSync(filename, 'utf8').trim().split('\n').reverse()) {
        if (!line) continue;
        try { const e = JSON.parse(line); if (!user || e.user === user) out.push(e); } catch { continue; }
        if (out.length >= limit) break;
      }
      return out;
    },
  };
}
