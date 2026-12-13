import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {StoreError} from './store.mjs';

/* Notifications to the shop's phones (Web Push), with no outside library: the admin, installed on a phone's home
   screen, subscribes once; a new order or quote request then pings it even when the admin is closed.
   The keys (VAPID, made here on first use) and the subscriptions live in DATA_DIR/push.json. Messages are
   encrypted as RFC 8291 (aes128gcm) asks and signed as RFC 8292 (VAPID) asks. */

const b64u = buf => Buffer.from(buf).toString('base64url');
const fromB64u = s => Buffer.from(String(s), 'base64url');
const hkdf = (salt, ikm, info, length) => {
  const prk = crypto.createHmac('sha256', salt).update(ikm).digest();
  return crypto.createHmac('sha256', prk).update(Buffer.concat([info, Buffer.from([1])])).digest().subarray(0, length);
};

// the message body for one subscription; salt and the sender's key pair can be given (tests use the RFC's example)
export function encrypt(payload, {p256dh, auth}, {salt = crypto.randomBytes(16), senderPrivate = null} = {}) {
  const uaPublic = fromB64u(p256dh), authSecret = fromB64u(auth);
  const sender = crypto.createECDH('prime256v1');
  if (senderPrivate) sender.setPrivateKey(fromB64u(senderPrivate)); else sender.generateKeys();
  const asPublic = sender.getPublicKey();
  const shared = sender.computeSecret(uaPublic);
  const ikm = hkdf(authSecret, shared, Buffer.concat([Buffer.from('WebPush: info\0'), uaPublic, asPublic]), 32);
  const cek = hkdf(salt, ikm, Buffer.from('Content-Encoding: aes128gcm\0'), 16);
  const nonce = hkdf(salt, ikm, Buffer.from('Content-Encoding: nonce\0'), 12);
  const cipher = crypto.createCipheriv('aes-128-gcm', cek, nonce);
  const body = Buffer.concat([cipher.update(Buffer.concat([Buffer.from(payload), Buffer.from([2])])), cipher.final(), cipher.getAuthTag()]);
  const header = Buffer.alloc(21); salt.copy(header, 0); header.writeUInt32BE(4096, 16); header.writeUInt8(asPublic.length, 20);
  return Buffer.concat([header, asPublic, body]);
}

// a device's own choices: the kinds it does not want, and quiet hours (Israel time) when only urgent messages come through
const PUSH_KINDS = ['orders', 'designs', 'suppliers', 'reports', 'system'];
const hhmm = t => t.toLocaleTimeString('en-GB', {timeZone: 'Asia/Jerusalem', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'});
export const inQuiet = (q, t = new Date()) => { if (!q) return false; const now = hhmm(t); return q.from < q.to ? now >= q.from && now < q.to : now >= q.from || now < q.to; };

// file: the shop's devices are in push.json; customers who asked to hear about their order are in their own book (own keys)
export function createPush(folder, {subject = 'mailto:admin@dfusreuven.co.il', send = (url, options) => fetch(url, options), now = () => new Date(), file = 'push.json', max = 20} = {}) {
  const filename = path.join(folder, file);
  let book = fs.existsSync(filename) ? JSON.parse(fs.readFileSync(filename, 'utf8')) : null;
  const write = () => { const tmp = `${filename}.tmp`; fs.writeFileSync(tmp, JSON.stringify(book, null, 1), {mode: 0o600}); fs.renameSync(tmp, filename); };
  if (!book) { const ecdh = crypto.createECDH('prime256v1'); ecdh.generateKeys(); book = {publicKey: b64u(ecdh.getPublicKey()), privateKey: b64u(ecdh.getPrivateKey()), subscriptions: []}; write(); }
  const pub = fromB64u(book.publicKey);
  const signingKey = crypto.createPrivateKey({format: 'jwk', key: {kty: 'EC', crv: 'P-256', d: book.privateKey, x: b64u(pub.subarray(1, 33)), y: b64u(pub.subarray(33, 65))}});
  const vapid = endpoint => {
    const head = b64u(JSON.stringify({typ: 'JWT', alg: 'ES256'}));
    const claims = b64u(JSON.stringify({aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: subject}));
    const signature = crypto.sign('sha256', Buffer.from(`${head}.${claims}`), {key: signingKey, dsaEncoding: 'ieee-p1363'});
    return `vapid t=${head}.${claims}.${b64u(signature)}, k=${book.publicKey}`;
  };
  return {
    get publicKey() { return book.publicKey; },
    get count() { return book.subscriptions.length; },
    // one device; the same endpoint again replaces the old one
    subscribe(raw, label = '', who = {}) {
      const endpoint = String(raw?.endpoint || ''), keys = raw?.keys || {};
      if (!/^https:\/\/[^\s]{10,800}$/.test(endpoint) || !/^[A-Za-z0-9_-]{80,100}$/.test(keys.p256dh || '') || !/^[A-Za-z0-9_-]{16,30}$/.test(keys.auth || '')) throw new StoreError('המכשיר לא נרשם להתראות. נסו שוב');
      // the same device again replaces itself (a customer's device: once per order)
      book.subscriptions = [...book.subscriptions.filter(s => !(s.endpoint === endpoint && (s.order || '') === (who.order || ''))), {endpoint, keys: {p256dh: keys.p256dh, auth: keys.auth}, label: String(label).slice(0, 60), at: new Date().toISOString(), ...(who.user ? {user: who.user} : {}), ...(who.staff ? {staff: true} : {}), ...(who.order ? {order: String(who.order)} : {})}].slice(-max);
      write();
      return book.subscriptions.length;
    },
    // devices no longer needed (a customer's, once the order is closed)
    drop(match) { const before = book.subscriptions.length; book.subscriptions = book.subscriptions.filter(s => !match(s)); if (book.subscriptions.length !== before) write(); },
    unsubscribe(endpoint) {
      const before = book.subscriptions.length;
      book.subscriptions = book.subscriptions.filter(s => s.endpoint !== endpoint);
      if (book.subscriptions.length !== before) write();
      return book.subscriptions.length;
    },
    // a device's choices (who: only its own person, or the owner, may read or change them)
    prefs(endpoint, value, who = null) {
      const s = book.subscriptions.find(x => x.endpoint === endpoint);
      if (!s || (who && !who.owner && s.user !== who.username)) throw new StoreError('המכשיר לא רשום להתראות. הפעילו התראות מחדש', 404);
      if (value !== undefined) {
        const time = t => typeof t === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(t), q = value?.quiet;
        s.prefs = {mute: [...new Set((Array.isArray(value?.mute) ? value.mute : []).filter(k => PUSH_KINDS.includes(k)))], quiet: q && time(q.from) && time(q.to) && q.from !== q.to ? {from: q.from, to: q.to} : null};
        write();
      }
      return s.prefs || {mute: [], quiet: null};
    },
    // to every device (or only one, for the test); ones the push service says are gone are removed
    // filter: which devices (a staff member's device gets only what their areas allow; the owner's gets everything)
    async notify(message, {only = '', filter = s => !s.staff} = {}) {
      const payload = JSON.stringify(message), gone = [];
      const wants = s => !(message.kind && s.prefs?.mute?.includes(message.kind)) && (message.urgent || !inQuiet(s.prefs?.quiet, now()));
      await Promise.all(book.subscriptions.filter(s => only ? s.endpoint === only : filter(s) && wants(s)).map(async s => {
        try {
          const r = await send(s.endpoint, {method: 'POST', headers: {Authorization: vapid(s.endpoint), TTL: '86400', Urgency: 'high', 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream'}, body: encrypt(payload, s.keys)});
          if (r.status === 404 || r.status === 410) gone.push(s.endpoint);
        } catch { /* the next message tries again */ }
      }));
      if (gone.length) { book.subscriptions = book.subscriptions.filter(s => !gone.includes(s.endpoint)); write(); }
      return book.subscriptions.length;
    },
  };
}
