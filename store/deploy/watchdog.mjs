#!/usr/bin/env node
/* Every 5 minutes (cron, installed by release.sh): does the site answer, and is the server's disk about to fill up?
   If the site does not answer twice in a row, the shop's phones get a notification (Web Push sent from here, so it
   works while the app is down) and the app is restarted once; when it answers again, another notification.
   The disk: one notification a day once less than 700 MB is left. Nothing runs while a deployment holds its lock.
   State in /var/lib/dfus-reuven/watchdog.json; a line in the log only when something happens. */
import fs from 'node:fs';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {createPush} from '../lib/webpush.mjs';

const DATA = process.env.DATA_DIR || '/var/lib/dfus-reuven/store';
const STATE = path.join(path.dirname(DATA), 'watchdog.json');
const SITE = 'https://www.dfusreuven.co.il/api/health', LOCAL = 'http://127.0.0.1:3106/api/health';
const log = text => console.log(`${new Date().toISOString()} ${text}`);

try { execFileSync('flock', ['-n', '/var/lock/dfus-reuven-deploy.lock', 'true'], {stdio: 'ignore'}); }
catch { process.exit(0); }

const state = fs.existsSync(STATE) ? JSON.parse(fs.readFileSync(STATE, 'utf8')) : {fails: 0, down: false, diskAlert: ''};
const answers = async url => { try { const r = await fetch(url, {signal: AbortSignal.timeout(12000)}); return r.ok && (await r.json()).ok === true; } catch { return false; } };
// only to devices the admin already registered (the app makes the keys; this never does)
const push = fs.existsSync(path.join(DATA, 'push.json')) ? createPush(DATA) : null;
const tell = async message => { try { await push?.notify({url: '/admin/today', tag: 'site', kind: 'system', urgent: true, ...message}); } catch (error) { log(`push failed: ${error.message}`); } };

const site = await answers(SITE);
if (site) {
  if (state.down) { log('site answers again'); await tell({title: 'האתר חזר לעבוד', body: `לא ענה מ־${new Date(state.downAt).toLocaleTimeString('he-IL', {timeZone: 'Asia/Jerusalem', hour: '2-digit', minute: '2-digit'})}`}); }
  Object.assign(state, {fails: 0, down: false});
} else {
  state.fails++;
  if (state.fails === 2) {
    const local = await answers(LOCAL);
    let restarted = false;
    if (!local) { try { execFileSync('pm2', ['restart', 'dfus-reuven-live'], {stdio: 'ignore', timeout: 60000}); restarted = true; } catch (error) { log(`restart failed: ${error.message}`); } }
    Object.assign(state, {down: true, downAt: new Date().toISOString()});
    log(`site down (app ${local ? 'answers' : 'does not answer'}${restarted ? ', restarted' : ''})`);
    await tell({title: 'האתר לא עונה', body: local ? 'האפליקציה עובדת; התקלה בדרך אליה (השרת או התעודה)' : restarted ? 'האתר הופעל מחדש אוטומטית' : 'ההפעלה מחדש לא הצליחה'});
  }
}

const disk = fs.statfsSync('/'), free = disk.bavail * disk.bsize, today = new Date().toISOString().slice(0, 10);
if (free < 700e6 && state.diskAlert !== today) {
  state.diskAlert = today;
  log(`disk almost full: ${(free / 1e6).toFixed(0)} MB left`);
  await tell({title: 'שטח האחסון בשרת כמעט נגמר', body: `נשארו ${(free / 1e6).toFixed(0)} MB. כשהוא נגמר האתר לא יוכל לשמור הזמנות`, tag: 'disk'});
}
fs.writeFileSync(STATE, JSON.stringify(state), {mode: 0o600});
