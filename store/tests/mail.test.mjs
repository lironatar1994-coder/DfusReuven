import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import net from 'node:net';
import path from 'node:path';
import zlib from 'node:zlib';
import {buildMessage, encodeHeader, smtpSend, createMailer, MailError} from '../lib/mailer.mjs';
import {orderEmail, quoteEmail, reportData, morningReport, backupEmail, startAutomations, BACKUP_FILES} from '../lib/automations.mjs';

const temp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'dr-mail-'));
const decodeWords = header => header.replace(/\r\n /g, '').replace(/=\?UTF-8\?B\?([^?]+)\?=/g, (_, b) => Buffer.from(b, 'base64').toString('utf8'));
const israel = (day, hour) => new Date(`${day}T${String(hour).padStart(2, '0')}:30:00+03:00`);   // October: Israel summer time
const order = (over = {}) => ({id: 'DR-TEST-1', token: 't', createdAt: '2026-10-14T06:00:00.000Z', status: 'request_saved', delivery: 'pickup', subtotal: 98, discount: 0, shipping: 0, total: 98,
  customer: {name: 'משפחת כהן', phone: '050-1234567', email: 'a@b.co', address: '', notes: '', neededBy: '2026-10-18'},
  items: [{productId: 'mug-classic', sku: '8501', name: 'ספל לבן קלאסי', quantity: 2, options: {color: 'לבן', sizeLabel: ''}, text: '', files: [{id: 'orig1', token: 'x', name: 'a.jpg', type: 'image/jpeg'}], design: {preview: {id: 'print1', token: 'y'}, print: {w: 20, h: 9.5, shape: 'rect'}, layout: 1, bg: '#ffffff', cells: [], texts: [{text: 'לאבא'}]}, listPrice: 49, quantityDiscount: 0, price: 49, total: 98}],
  ...over});

test('Hebrew subjects and file names survive the MIME message, and header injection is removed', () => {
  const subject = 'הזמנה חדשה DR-1: ספל לבן קלאסי ×2, ‏98 ₪, עד יום ראשון';
  const encoded = encodeHeader(subject);
  assert.ok(encoded.split('\r\n ').every(word => word.length <= 75));
  assert.equal(decodeWords(encoded), subject);
  assert.equal(encodeHeader('Hi\r\nBcc: x@y.z'), 'Hi Bcc: x@y.z');
  const raw = buildMessage({from: 'shop@gmail.com', fromName: 'אתר דפוס ראובן', to: ['owner@gmail.com'], subject, text: 'שלום', html: '<p>שלום</p>', attachments: [{filename: 'קובץ הדפסה.jpg', contentType: 'image/jpeg', content: Buffer.from('jpg')}]});
  assert.match(raw, /^From: =\?UTF-8\?B\?/);
  assert.match(raw, /filename="file.jpg"; filename\*=UTF-8''%D7%A7/);
  assert.ok(raw.includes(Buffer.from('jpg').toString('base64')));
  assert.ok(raw.split('\r\n').every(line => line.length <= 998));
});

// a tiny SMTP server on plain TCP: enough to check the conversation
function fakeSmtp({authOk = true} = {}) {
  const seen = [];
  const server = net.createServer(socket => {
    let data = false, body = '', buffer = '';
    socket.write('220 test ready\r\n');
    socket.on('data', chunk => {
      buffer += chunk.toString('latin1');
      if (data) { body += buffer; buffer = ''; if (body.endsWith('\r\n.\r\n')) { data = false; seen.push({body}); socket.write('250 queued\r\n'); } return; }
      let end;
      while ((end = buffer.indexOf('\r\n')) >= 0) {
        const line = buffer.slice(0, end); buffer = buffer.slice(end + 2); seen.push(line);
        if (line.startsWith('EHLO')) socket.write('250-test\r\n250 AUTH LOGIN\r\n');
        else if (line === 'AUTH LOGIN') socket.write('334 VXNlcm5hbWU6\r\n');
        else if (seen.filter(l => typeof l === 'string').length === 3) socket.write('334 UGFzc3dvcmQ6\r\n');
        else if (seen.filter(l => typeof l === 'string').length === 4) socket.write(authOk ? '235 ok\r\n' : '535 5.7.8 Username and Password not accepted\r\n');
        else if (line.startsWith('MAIL FROM') || line.startsWith('RCPT TO')) socket.write('250 ok\r\n');
        else if (line === 'DATA') { socket.write('354 go\r\n'); data = true; body = buffer; buffer = ''; }
        else if (line === 'QUIT') { socket.write('221 bye\r\n'); socket.end(); }
      }
    });
  });
  return new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve({server, seen, port: server.address().port})));
}

test('the SMTP client logs in, sends the message dot-stuffed and explains a rejected password in Hebrew', async () => {
  const ok = await fakeSmtp();
  await smtpSend({host: '127.0.0.1', port: ok.port, secure: false, user: 'shop@gmail.com', pass: 'abcdefghijklmnop', from: 'shop@gmail.com', to: ['owner@gmail.com'], raw: 'Subject: x\r\n\r\n.line starting with a dot'});
  assert.equal(ok.seen[2], Buffer.from('shop@gmail.com').toString('base64'));
  assert.equal(ok.seen[3], Buffer.from('abcdefghijklmnop').toString('base64'));
  assert.ok(ok.seen.includes('RCPT TO:<owner@gmail.com>'));
  assert.ok(ok.seen.find(s => s.body).body.includes('\r\n..line starting with a dot\r\n.\r\n'));
  ok.server.close();
  const bad = await fakeSmtp({authOk: false});
  await assert.rejects(smtpSend({host: '127.0.0.1', port: bad.port, secure: false, user: 'a@gmail.com', pass: 'wrongpassword', from: 'a@gmail.com', to: ['b@gmail.com'], raw: 'x'}), error => error instanceof MailError && /סיסמת האפליקציה/.test(error.message));
  bad.server.close();
});

test('settings keep the password private, validate addresses and nothing is queued before Gmail is connected', () => {
  const folder = temp();
  const mailer = createMailer(folder, {env: {}, defaultTo: 'R88000@gmail.com', send: async () => {}});
  assert.equal(mailer.configured(), false);
  assert.equal(mailer.enqueue({kind: 'order', subject: 'x'}), false);
  assert.throws(() => mailer.saveSettings({user: 'not-an-email'}));
  assert.throws(() => mailer.saveSettings({user: 'shop@gmail.com', pass: 'short'}));
  assert.throws(() => mailer.saveSettings({user: 'shop@gmail.com', to: 'ok@gmail.com, bad'}));
  const status = mailer.saveSettings({user: 'Shop@Gmail.com', pass: 'abcd efgh ijkl mnop', to: ''});
  assert.equal(status.configured, true);
  assert.deepEqual(status.to, ['r88000@gmail.com']);
  assert.equal(JSON.stringify(status).includes('abcdefghijklmnop'), false);
  assert.equal(mailer.config().pass, 'abcdefghijklmnop');
  // saving without a password keeps the stored one; turning a flag off stops that kind of mail
  mailer.saveSettings({flags: {quotes: false}});
  assert.equal(mailer.config().pass, 'abcdefghijklmnop');
  assert.equal(mailer.wants('quotes'), false);
  assert.equal(mailer.wants('orders'), true);
  assert.equal((fs.statSync(path.join(folder, 'mail-settings.json')).mode & 0o077) === 0 || process.platform === 'win32', true);
});

test('queued mail is sent once, retried with a delay when Gmail fails, and given up after two days', async () => {
  const folder = temp();
  let clock = Date.parse('2026-10-14T06:00:00Z'), fail = true;
  const sent = [];
  const mailer = createMailer(folder, {env: {}, now: () => clock, send: async message => { if (fail) throw Object.assign(new Error('down'), {code: 'ECONNREFUSED'}); sent.push(message); }});
  mailer.saveSettings({user: 'shop@gmail.com', pass: 'abcdefghijklmnop', to: 'owner@gmail.com'});
  fs.mkdirSync(path.join(folder, 'uploads'), {recursive: true});
  fs.writeFileSync(path.join(folder, 'uploads', 'print1'), Buffer.from('JPEGDATA'));
  assert.equal(mailer.enqueue({kind: 'order', subject: 'הזמנה', text: 't', html: '<p>t</p>', attachments: [{path: 'uploads/print1', filename: 'DR-1.jpg', contentType: 'image/jpeg'}, {path: '../../etc/passwd', filename: 'x'}]}), true);
  await mailer.flush();
  assert.equal(sent.length, 0);
  assert.equal(mailer.status().pending, 1);
  assert.match(mailer.status().log[0].error, /אין כרגע חיבור/);
  fail = false;
  await mailer.flush();                 // the retry waits a minute
  assert.equal(sent.length, 0);
  clock += 61e3;
  await mailer.flush();
  assert.equal(sent.length, 1);
  assert.ok(sent[0].raw.includes(Buffer.from('JPEGDATA').toString('base64')));
  assert.equal(sent[0].raw.includes('passwd'), false);
  await mailer.flush();
  assert.equal(sent.length, 1);
  assert.equal(mailer.status().pending, 0);
  fail = true;
  mailer.enqueue({kind: 'report', subject: 'r', text: 'r'});
  clock += 49 * 3600e3;
  await mailer.flush();
  assert.equal(mailer.status().pending, 0);
  assert.equal(mailer.status().failed, 1);
});

test('a new-order email carries the print file, the customer and the needed-by date', () => {
  const uploads = {print1: {type: 'image/jpeg', bytes: 1000}, orig1: {type: 'image/jpeg', bytes: 5000}};
  const mail = orderEmail(order(), {uploads, publicUrl: 'https://shop.test'});
  assert.match(mail.subject, /DR-TEST-1: ספל לבן קלאסי ×2/);
  assert.match(mail.subject, /עד 18\.10/);
  assert.deepEqual(mail.attachments, [{path: 'uploads/print1', filename: 'DR-TEST-1-1-8501-x2.jpg', contentType: 'image/jpeg'}]);
  assert.ok(mail.html.includes('משפחת כהן') && mail.html.includes('https://wa.me/972501234567') && mail.html.includes('https://shop.test/admin#DR-TEST-1'));
  assert.ok(mail.html.includes('לאבא'));
  // a line without a design sends the original photos; a huge one becomes a private link instead
  const plain = order({items: [{...order().items[0], design: undefined}]});
  const big = orderEmail(plain, {uploads: {orig1: {type: 'image/jpeg', bytes: 30 * 1024 * 1024}}, publicUrl: 'https://shop.test'});
  assert.equal(big.attachments.length, 0);
  assert.ok(big.html.includes('https://shop.test/files/orig1?token=x'));
  const injected = quoteEmail({id: 'Q-1', createdAt: '2026-10-14T06:00:00.000Z', customer: {name: '<script>', phone: '0501234567', email: ''}, message: 'שלום <b>'}, {publicUrl: 'https://shop.test'});
  assert.equal(injected.html.includes('<script>'), false);
  assert.ok(injected.html.includes('&lt;script&gt;'));
});

test('the morning report sorts late, due, waiting and uncollected orders and counts what to take from stock', () => {
  const now = israel('2026-10-15', 8);
  const state = {orders: {
    a: order({id: 'A', customer: {...order().customer, neededBy: '2026-10-13'}}),
    b: order({id: 'B', status: 'in_review', customer: {...order().customer, neededBy: '2026-10-15'}}),
    c: order({id: 'C', customer: {...order().customer, neededBy: '2026-10-16'}}),
    d: order({id: 'D', status: 'ready', history: [{at: '2026-10-10T09:00:00Z', from: 'in_review', to: 'ready'}]}),
    e: order({id: 'E', status: 'completed'}),
  }, contacts: {q: {id: 'Q', createdAt: '2026-10-13T09:00:00Z', customer: {name: 'גן', phone: '03'}, message: 'כמה עולים 30 ספלים?'}}, subscriptions: {}};
  const r = reportData(state, {now});
  assert.deepEqual(r.late.map(o => o.id), ['A']);
  assert.deepEqual(r.dueToday.map(o => o.id), ['B']);
  assert.deepEqual(r.dueTomorrow.map(o => o.id), ['C']);
  assert.deepEqual(r.waiting.map(o => o.id), ['A', 'C']);
  assert.deepEqual(r.notCollected.map(o => o.id), ['D']);
  assert.equal(r.openQuotes.length, 1);
  assert.deepEqual(r.materials, [{name: 'ספל לבן קלאסי', detail: 'לבן', quantity: 6, orders: 3}]);
  const mail = morningReport(state, {now, publicUrl: 'https://shop.test'});
  assert.match(mail.subject, /1 באיחור, 1 להיום, 1 למחר, 2 ממתינות לטיפול/);
  assert.match(morningReport({orders: {}, contacts: {}}, {now, publicUrl: 'x'}).subject, /אין משימות דחופות/);
});

test('the clock sends one report on weekday mornings, none on Shabbat, and backs up only changed data', async () => {
  const folder = temp();
  let clock = israel('2026-10-18', 7);                 // a Sunday, before eight
  const sent = [];
  const mailer = createMailer(folder, {env: {}, send: async message => sent.push(message)});
  mailer.saveSettings({user: 'shop@gmail.com', pass: 'abcdefghijklmnop', to: 'owner@gmail.com', flags: {backup: false}});
  const storage = {folder, state: {orders: {}, contacts: {}, subscriptions: {}}};
  const clockA = startAutomations({storage, mailer, publicUrl: 'https://shop.test', now: () => clock});
  const clockB = startAutomations({storage, mailer, publicUrl: 'https://shop.test', now: () => clock});   // a second copy of the site
  clockA.stop(); clockB.stop();
  await clockA.tick();
  assert.equal(sent.length, 0);
  clock = israel('2026-10-18', 8);
  await Promise.all([clockA.tick(), clockB.tick()]);
  await clockA.tick();
  assert.equal(sent.filter(m => /דוח בוקר/.test(decodeWords(m.raw.match(/^Subject: (.*(?:\r\n .*)*)/m)[1]))).length, 1);
  clock = israel('2026-10-24', 9);                     // Shabbat
  await clockA.tick();
  assert.equal(sent.length, 1);
  // backups: on, sent at night, skipped the next night when nothing changed, sent again after a change
  // (nights before 25/10, when Israel moves back to winter time and 02:30 summer time is 01:30)
  mailer.saveSettings({flags: {backup: true, report: false}});
  fs.writeFileSync(path.join(folder, 'store.json'), '{"orders":{}}');
  clock = israel('2026-10-20', 2);
  await clockA.tick();
  clock = israel('2026-10-21', 2);
  await clockA.tick();
  assert.equal(sent.length, 2);
  fs.writeFileSync(path.join(folder, 'store.json'), '{"orders":{"x":1}}');
  clock = israel('2026-10-22', 2);
  await clockA.tick();
  assert.equal(sent.length, 3);
});

test('the backup holds the order data and settings but never the Gmail password', () => {
  const folder = temp();
  fs.writeFileSync(path.join(folder, 'store.json'), '{"orders":{"DR-1":{}}}');
  fs.writeFileSync(path.join(folder, 'prices.json'), '{}');
  fs.writeFileSync(path.join(folder, 'mail-settings.json'), '{"pass":"secretsecretsecr"}');
  const {message, hash} = backupEmail(folder, {now: israel('2026-10-15', 2), state: {orders: {'DR-1': {}}}, publicUrl: 'https://shop.test'});
  assert.equal(hash.length, 64);
  const bundle = JSON.parse(zlib.gunzipSync(Buffer.from(message.attachments[0].content, 'base64')));
  assert.deepEqual(Object.keys(bundle.files).sort(), ['prices.json', 'store.json']);
  assert.equal(JSON.stringify(bundle).includes('secretsecretsecr'), false);
  assert.equal(BACKUP_FILES.includes('mail-settings.json'), false);
  assert.equal(message.attachments[0].filename, 'dfus-reuven-backup-2026-10-15.json.gz');
  // supplier data comes as text from its own export, and a change in it makes the night's backup different
  const withSuppliers = backupEmail(folder, {now: israel('2026-10-15', 2), state: {}, publicUrl: 'https://shop.test', extra: {'suppliers.json': '{"version":1}'}});
  assert.deepEqual(Object.keys(JSON.parse(zlib.gunzipSync(Buffer.from(withSuppliers.message.attachments[0].content, 'base64'))).files).sort(), ['prices.json', 'store.json', 'suppliers.json']);
  assert.notEqual(withSuppliers.hash, hash);
});

test('the morning summary also goes to the phones once a weekday, even with the report email off', async () => {
  const folder = temp();
  let clock = israel('2026-10-18', 9);
  const pushed = [];
  const mailer = createMailer(folder, {env: {}, send: async () => {}});
  mailer.saveSettings({user: 'shop@gmail.com', pass: 'abcdefghijklmnop', to: 'owner@gmail.com', flags: {report: false, backup: false}});
  const storage = {folder, state: {orders: {}, contacts: {}, subscriptions: {}}};
  const auto = startAutomations({storage, mailer, publicUrl: 'https://shop.test', now: () => clock, morningPush: async m => { pushed.push(m.subject); }});
  auto.stop();
  await auto.tick(); await auto.tick();
  assert.equal(pushed.length, 1); assert.match(pushed[0], /אין משימות דחופות/);
  clock = israel('2026-10-24', 9);                     // Shabbat
  await auto.tick();
  assert.equal(pushed.length, 1);
});

test('a ready pickup order waiting three days gets one reminder email; the week summary goes Saturday night', async () => {
  const folder = temp();
  let clock = israel('2026-10-20', 10);
  const sent = [], weeks = [];
  const mailer = createMailer(folder, {env: {}, send: async message => sent.push(message)});
  mailer.saveSettings({user: 'shop@gmail.com', pass: 'abcdefghijklmnop', to: 'owner@gmail.com', flags: {report: false, backup: false}});
  const ready = (id, email, days) => ({id, number: 101, status: 'ready', delivery: 'pickup', createdAt: '2026-10-10T08:00:00Z', customer: {name: 'דנה כהן', phone: '0501234567', email}, items: [{name: 'ספל', quantity: 1, total: 49}], total: 49, history: [{at: new Date(clock - days * 864e5).toISOString(), from: 'in_review', to: 'ready'}]});
  let saves = 0;
  const storage = {folder, save: () => saves++, state: {orders: {a: ready('DR-A', 'dana@example.com', 4), b: ready('DR-B', 'x@example.com', 1), c: ready('DR-C', '', 5)}, contacts: {}, subscriptions: {}}};
  const auto = startAutomations({storage, mailer, publicUrl: 'https://shop.test', business: {name: 'דפוס ראובן', address: 'ז׳בוטינסקי 84, בני ברק', hours: 'א׳–ה׳'}, now: () => clock, weeklyPush: async () => weeks.push(1)});
  auto.stop();
  await auto.tick(); await auto.tick();
  const reminders = sent.filter(m => /מחכה/.test(decodeWords(m.raw.match(/^Subject: (.*(?:\r\n .*)*)/m)[1])));
  assert.equal(reminders.length, 1, 'only the order ready three days ago, once');
  assert.ok(storage.state.orders.a.pickupReminderAt && !storage.state.orders.b.pickupReminderAt); assert.ok(saves >= 1);
  assert.equal(weeks.length, 0);
  clock = israel('2026-10-24', 21);                    // Saturday night
  await auto.tick(); await auto.tick();
  assert.equal(weeks.length, 1);
});
