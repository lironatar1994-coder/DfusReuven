import tls from 'node:tls';
import net from 'node:net';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {StoreError, validEmail} from './store.mjs';

/* Email for the shop, with no packages: a small SMTP client (Gmail on port 465), a MIME builder that keeps Hebrew
   subjects and file names intact, and a queue on disk so a message waits and retries when Gmail is unreachable.
   The Gmail address and app password are typed by the shop in /admin/settings (or set as MAIL_USER/MAIL_PASS);
   the password is stored only in mail-settings.json inside the data folder and is never sent back to the browser. */

const clean = value => String(value ?? '').replace(/[\r\n\t]+/g, ' ').trim();
const base64 = value => Buffer.from(value, 'utf8').toString('base64');

// RFC 2047: non-ASCII header text as UTF-8 encoded words, each under 75 characters.
export function encodeHeader(value) {
  const text = clean(value);
  if (/^[\x20-\x7e]*$/.test(text)) return text;
  const words = [];
  let word = '';
  for (const char of text) {
    if (Buffer.byteLength(word + char) > 42) { words.push(word); word = ''; }
    word += char;
  }
  if (word) words.push(word);
  return words.map(w => `=?UTF-8?B?${base64(w)}?=`).join('\r\n ');
}
const lines76 = text => text.replace(/.{1,76}/g, '$&\r\n');
// the plain-ASCII file name for old mail apps (the full Hebrew name goes in filename*)
const asciiName = name => {
  const text = clean(name), ext = (text.match(/\.[A-Za-z0-9]{1,5}$/) || [''])[0];
  const stem = text.slice(0, text.length - ext.length).replace(/[^\w.-]+/g, '-').replace(/-+/g, '-').replace(/^[-.]+|[-.]+$/g, '').slice(0, 80);
  return (stem || 'file') + ext.toLowerCase();
};

export function buildMessage({from, fromName = '', to, subject, text = '', html = '', attachments = [], date = new Date()}) {
  const id = crypto.randomBytes(12).toString('hex');
  const mixed = `mixed-${id}`, alternative = `alt-${id}`;
  const out = [
    `From: ${fromName ? `${encodeHeader(fromName)} <${from}>` : from}`,
    `To: ${to.join(', ')}`,
    `Subject: ${encodeHeader(subject)}`,
    `Date: ${date.toUTCString().replace('GMT', '+0000')}`,
    `Message-ID: <${id}@dfusreuven.co.il>`,
    'MIME-Version: 1.0',
    `Content-Type: multipart/mixed; boundary="${mixed}"`,
    '',
    `--${mixed}`,
    `Content-Type: multipart/alternative; boundary="${alternative}"`,
    '',
    `--${alternative}`,
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
    '',
    lines76(base64(text)),
    `--${alternative}`,
    'Content-Type: text/html; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
    '',
    lines76(base64(html || `<pre>${text}</pre>`)),
    `--${alternative}--`,
  ];
  for (const file of attachments) {
    const name = clean(file.filename) || 'file';
    out.push(`--${mixed}`,
      `Content-Type: ${clean(file.contentType) || 'application/octet-stream'}; name="${asciiName(name)}"`,
      'Content-Transfer-Encoding: base64',
      `Content-Disposition: attachment; filename="${asciiName(name)}"; filename*=UTF-8''${encodeURIComponent(name)}`,
      '',
      lines76(file.content.toString('base64')));
  }
  out.push(`--${mixed}--`, '');
  return out.join('\r\n');
}

export class MailError extends Error {
  constructor(message, detail = '') { super(message); this.detail = detail; }
}
// What went wrong, in words the shop can act on.
function explain(error) {
  if (error instanceof MailError) return error;
  const code = error?.code || '';
  if (/ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ECONNRESET|EHOSTUNREACH|ETIMEDOUT/.test(code) || /timeout/i.test(error?.message)) return new MailError('אין כרגע חיבור לשרת המייל. ננסה שוב בעוד כמה דקות', error.message);
  return new MailError('שליחת המייל נכשלה', error?.message || String(error));
}

// One SMTP session: greeting, EHLO, AUTH LOGIN, envelope, DATA. `secure:false` is only for the local test server.
export async function smtpSend({host, port = 465, secure = true, user, pass, from, to, raw, timeout = 30000}) {
  const socket = secure ? tls.connect({host, port, servername: host}) : net.connect({host, port});
  socket.setTimeout(timeout, () => socket.destroy(Object.assign(new Error('SMTP timeout'), {code: 'ETIMEDOUT'})));
  const replies = [], waiting = [];
  let partial = [], buffer = '', failure = null;
  const fail = error => { failure ||= error; while (waiting.length) waiting.shift().reject(failure); };
  socket.on('data', chunk => {
    buffer += chunk.toString('latin1');
    let end;
    while ((end = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, end).replace(/\r$/, '');
      buffer = buffer.slice(end + 1);
      partial.push(line);
      if (/^\d{3}(?: |$)/.test(line)) {
        const reply = {code: Number(line.slice(0, 3)), text: partial.join(' ')};
        partial = [];
        if (waiting.length) waiting.shift().resolve(reply); else replies.push(reply);
      }
    }
  });
  socket.on('error', fail);
  socket.on('close', () => fail(Object.assign(new Error('SMTP connection closed'), {code: 'ECONNRESET'})));
  const next = () => replies.length ? Promise.resolve(replies.shift()) : failure ? Promise.reject(failure) : new Promise((resolve, reject) => waiting.push({resolve, reject}));
  const expect = async codes => {
    const reply = await next();
    if (codes.includes(reply.code)) return reply;
    if (reply.code === 535 || reply.code === 534) throw new MailError('Gmail לא אישר את הכניסה. בדקו את כתובת ה-Gmail ואת סיסמת האפליקציה (16 אותיות)', reply.text);
    if (reply.code === 550 || reply.code === 553) throw new MailError('Gmail דחה את כתובת הנמען. בדקו את כתובות המייל לקבלת ההתראות', reply.text);
    if (reply.code === 552) throw new MailError('המייל גדול מדי לשליחה', reply.text);
    throw new MailError('שרת המייל דחה את ההודעה', reply.text);
  };
  const command = (line, codes) => { socket.write(line + '\r\n'); return expect(codes); };
  try {
    await expect([220]);
    await command('EHLO dfusreuven.co.il', [250]);
    await command('AUTH LOGIN', [334]);
    await command(base64(user), [334]);
    await command(base64(pass), [235]);
    await command(`MAIL FROM:<${from}>`, [250]);
    for (const address of to) await command(`RCPT TO:<${address}>`, [250, 251]);
    await command('DATA', [354]);
    socket.write(raw.replace(/\r\n\./g, '\r\n..') + '\r\n.\r\n');
    await expect([250]);
    socket.write('QUIT\r\n');
  } catch (error) {
    throw explain(error);
  } finally {
    socket.end();
    setTimeout(() => socket.destroy(), 1000).unref();
  }
}

const FLAGS = ['orders', 'quotes', 'jobs', 'customers', 'report', 'backup'];
const RETRY_MINUTES = [1, 5, 15, 30, 60, 120, 240];
const MAX_AGE = 48 * 3600e3;
const MAX_ATTACHMENTS = 18 * 1024 * 1024;   // Gmail allows 25MB with encoding overhead

export function parseRecipients(value) {
  const list = (Array.isArray(value) ? value : String(value || '').split(/[\s,;]+/)).map(v => String(v).trim().toLowerCase()).filter(Boolean);
  if (list.length > 5) throw new StoreError('אפשר עד 5 כתובות לקבלת התראות');
  for (const email of list) if (!validEmail(email)) throw new StoreError(`הכתובת ${email} אינה תקינה`);
  return [...new Set(list)];
}

export function createMailer(folder, {env = process.env, defaultTo = '', send = smtpSend, now = () => Date.now()} = {}) {
  const root = path.join(folder, 'mail');
  const dirs = {queue: path.join(root, 'queue'), failed: path.join(root, 'failed'), outbox: path.join(root, 'outbox'), locks: path.join(root, 'locks')};
  for (const dir of Object.values(dirs)) fs.mkdirSync(dir, {recursive: true, mode: 0o700});
  const settingsFile = path.join(folder, 'mail-settings.json');
  const logFile = path.join(root, 'log.jsonl');
  const fileTransport = env.MAIL_TRANSPORT === 'file';
  let flushing = null;

  const readSettings = () => { try { return JSON.parse(fs.readFileSync(settingsFile, 'utf8')); } catch { return {}; } };
  function config() {
    const saved = readSettings();
    const fromEnv = Boolean(env.MAIL_USER && env.MAIL_PASS);
    const user = (fromEnv ? env.MAIL_USER : saved.user || '').trim().toLowerCase();
    const pass = (fromEnv ? env.MAIL_PASS : saved.pass || '').replace(/\s+/g, '');
    const to = env.MAIL_TO ? parseRecipients(env.MAIL_TO) : saved.to?.length ? saved.to : defaultTo ? [defaultTo.toLowerCase()] : [];
    const flags = Object.fromEntries(FLAGS.map(f => [f, saved.flags?.[f] !== false]));
    return {user, pass, to, flags, source: fromEnv ? 'env' : saved.user ? 'admin' : 'none', host: env.MAIL_HOST || 'smtp.gmail.com', port: Number(env.MAIL_PORT || 465)};
  }
  const configured = (c = config()) => fileTransport || Boolean(c.user && c.pass && c.to.length);
  const wants = flag => configured() && config().flags[flag];

  function log(entry) {
    fs.appendFileSync(logFile, JSON.stringify({at: new Date(now()).toISOString(), ...entry}) + '\n', {mode: 0o600});
    // keep the log short: the last 300 lines
    const rows = fs.readFileSync(logFile, 'utf8').trim().split('\n');
    if (rows.length > 400) fs.writeFileSync(logFile, rows.slice(-300).join('\n') + '\n', {mode: 0o600});
  }
  const recentLog = (limit = 20) => { try { return fs.readFileSync(logFile, 'utf8').trim().split('\n').filter(Boolean).slice(-limit).reverse().map(row => JSON.parse(row)); } catch { return []; } };

  // Attachments are kept by reference (a file in the data folder) or inline (base64, for small generated files).
  function attachmentsOf(message) {
    const files = [], skipped = [];
    let total = 0;
    for (const file of message.attachments || []) {
      let content = null;
      if (file.content) content = Buffer.from(file.content, 'base64');
      else if (file.path) {
        const full = path.resolve(folder, file.path);
        if (full.startsWith(path.resolve(folder) + path.sep) && fs.existsSync(full)) content = fs.readFileSync(full);
      }
      if (!content) { skipped.push(file.filename); continue; }
      if (total + content.length > MAX_ATTACHMENTS) { skipped.push(file.filename); continue; }
      total += content.length;
      files.push({filename: file.filename, contentType: file.contentType, content});
    }
    return {files, skipped};
  }

  async function deliver(message, c = config()) {
    const {files} = attachmentsOf(message);
    const to = message.to?.length ? message.to : c.to;
    const raw = buildMessage({from: c.user || 'site@dfusreuven.co.il', fromName: 'אתר דפוס ראובן', to, subject: message.subject, text: message.text, html: message.html, attachments: files, date: new Date(now())});
    if (fileTransport) {
      fs.writeFileSync(path.join(dirs.outbox, `${new Date(now()).toISOString().replace(/[:.]/g, '-')}-${message.kind || 'mail'}-${crypto.randomBytes(3).toString('hex')}.eml`), raw, {mode: 0o600});
      return;
    }
    await send({host: c.host, port: c.port, user: c.user, pass: c.pass, from: c.user, to, raw});
  }

  // Queue a message for the shop. Nothing is queued while email is not set up, so old alerts never pile up.
  function enqueue(message) {
    if (!configured()) return false;
    const job = {id: `${now()}-${crypto.randomBytes(4).toString('hex')}`, createdAt: now(), attempts: 0, nextAt: 0, message};
    fs.writeFileSync(path.join(dirs.queue, `${job.id}.json`), JSON.stringify(job), {mode: 0o600});
    return true;
  }

  // Send what is due. A job is claimed by renaming it, so two running copies of the site never send it twice.
  async function flushQueue() {
    for (const name of fs.readdirSync(dirs.queue)) {
      const file = path.join(dirs.queue, name);
      if (name.includes('.json.') && now() - fs.statSync(file).mtimeMs > 10 * 60e3) { try { fs.renameSync(file, file.replace(/\.json\..*$/, '.json')); } catch { /* claimed again meanwhile */ } }
    }
    const jobs = fs.readdirSync(dirs.queue).filter(n => n.endsWith('.json')).sort();
    for (const name of jobs) {
      const file = path.join(dirs.queue, name), claimed = `${file}.${process.pid}`;
      try { fs.renameSync(file, claimed); } catch { continue; }
      fs.utimesSync(claimed, new Date(), new Date());   // a fresh claim is never mistaken for an abandoned one
      const job = JSON.parse(fs.readFileSync(claimed, 'utf8'));
      const release = () => fs.renameSync(claimed, file);
      if (now() - job.createdAt > MAX_AGE) {
        fs.renameSync(claimed, path.join(dirs.failed, name));
        log({kind: job.message.kind, subject: job.message.subject, ok: false, error: 'לא נשלח במשך יומיים'});
        continue;
      }
      if (job.nextAt > now() || !configured()) { release(); continue; }
      try {
        await deliver(job.message);
        fs.unlinkSync(claimed);
        log({kind: job.message.kind, subject: job.message.subject, ok: true});
      } catch (error) {
        const reason = explain(error);
        job.attempts += 1;
        job.nextAt = now() + RETRY_MINUTES[Math.min(job.attempts - 1, RETRY_MINUTES.length - 1)] * 60e3;
        job.lastError = reason.message;
        fs.writeFileSync(claimed, JSON.stringify(job), {mode: 0o600});
        release();
        log({kind: job.message.kind, subject: job.message.subject, ok: false, error: reason.message, detail: reason.detail});
      }
    }
    const failed = fs.readdirSync(dirs.failed).sort();
    for (const name of failed.slice(0, Math.max(0, failed.length - 50))) fs.unlinkSync(path.join(dirs.failed, name));
  }
  const flush = () => (flushing ||= flushQueue().finally(() => { flushing = null; }));

  // Send right away and report the result (the test button and "send now" in /admin/settings).
  async function sendNow(message) {
    const c = config();
    if (!configured(c)) throw new StoreError('עדיין לא הוגדר חשבון Gmail לשליחה', 409);
    try {
      await deliver(message, c);
      log({kind: message.kind, subject: message.subject, ok: true});
    } catch (error) {
      const reason = explain(error);
      log({kind: message.kind, subject: message.subject, ok: false, error: reason.message, detail: reason.detail});
      throw new StoreError(reason.message, 502);
    }
  }

  // Once a day per job (morning report, backup): an exclusive lock file decides which copy of the site does it.
  function claimDaily(name) {
    try { fs.closeSync(fs.openSync(path.join(dirs.locks, name), 'wx')); return true; } catch { return false; }
  }

  function saveSettings(raw) {
    if (!raw || typeof raw !== 'object') throw new StoreError('נתוני ההגדרות אינם תקינים');
    const saved = readSettings();
    const user = String(raw.user ?? saved.user ?? '').trim().toLowerCase();
    if (user && !validEmail(user)) throw new StoreError('כתובת ה-Gmail אינה תקינה');
    const typed = typeof raw.pass === 'string' ? raw.pass.replace(/\s+/g, '') : '';
    if (typed && !/^[\x21-\x7e]{8,64}$/.test(typed)) throw new StoreError('סיסמת האפליקציה אינה תקינה. מעתיקים אותה כמו שהיא, 16 אותיות');
    const pass = raw.clearPass === true ? '' : typed || saved.pass || '';
    const to = raw.to === undefined ? saved.to || [] : parseRecipients(raw.to);
    const flags = Object.fromEntries(FLAGS.map(f => [f, typeof raw.flags?.[f] === 'boolean' ? raw.flags[f] : saved.flags?.[f] !== false]));
    const next = {user, pass, to, flags, updatedAt: new Date(now()).toISOString()};
    const temporary = `${settingsFile}.tmp`;
    fs.writeFileSync(temporary, JSON.stringify(next, null, 2), {mode: 0o600});
    fs.renameSync(temporary, settingsFile);
    return status();
  }

  function status() {
    const c = config();
    const queue = fs.readdirSync(dirs.queue).filter(n => n.endsWith('.json') || n.includes('.json.'));
    return {configured: configured(c), transport: fileTransport ? 'file' : 'smtp', source: c.source, user: c.user, hasPassword: Boolean(c.pass), to: c.to, defaultTo, flags: c.flags,
      pending: queue.length, failed: fs.readdirSync(dirs.failed).length, log: recentLog()};
  }

  return {config, configured, wants, enqueue, flush, sendNow, claimDaily, saveSettings, status, folder: root};
}
