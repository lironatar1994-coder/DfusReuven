import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

/* "מה חדש": the last 80 things the shop was told about (the same ones a phone gets as a notification), kept even when no
   phone has notifications on or a phone was in its quiet hours. Each says who may see it: an area (orders, designs,
   suppliers, reports), 'system' for the owner alone, or `to` one person (an order given to them). DATA_DIR/alerts.json */
export const ALERT_KINDS = ['orders', 'designs', 'suppliers', 'reports', 'system'];

export function createAlerts(folder, {keep = 80, now = () => new Date()} = {}) {
  const filename = path.join(folder, 'alerts.json');
  let list = [];
  try { list = JSON.parse(fs.readFileSync(filename, 'utf8')); } catch { list = []; }
  const write = () => { const tmp = `${filename}.tmp`; fs.writeFileSync(tmp, JSON.stringify(list)); fs.renameSync(tmp, filename); };
  return {
    add({title, body = '', url = '', kind = 'system', to = ''}) {
      const entry = {id: crypto.randomBytes(5).toString('hex'), at: now().toISOString(), title: String(title || '').slice(0, 120), body: String(body || '').slice(0, 200), url: String(url || '').slice(0, 200), kind: ALERT_KINDS.includes(kind) ? kind : 'system', ...(to ? {to: String(to)} : {})};
      list = [entry, ...list].slice(0, keep); write();
      return entry;
    },
    // what one person may see: their own, and their areas; the owner sees every area and the shop's system news
    for(who) {
      if (!who) return [];
      return list.filter(a => a.to ? a.to === who.username : who.owner || (a.kind !== 'system' && who.caps.includes(a.kind)));
    },
  };
}
