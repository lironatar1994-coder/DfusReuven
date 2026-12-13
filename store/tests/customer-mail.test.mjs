import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import {customerOrderEmail, customerReadyEmail, customerDesignEmail, orderLink, proofLink} from '../lib/automations.mjs';

const business = {name: 'דפוס ראובן', phone: '+97235785651', phoneDisplay: '03-5785651', address: 'ז׳בוטינסקי 84, בני ברק', hours: 'ראשון–חמישי 09:30–18:30'};
const publicUrl = 'https://www.example.co.il';
const order = {id: 'DR-TEST-1', number: 1042, token: 'a'.repeat(48), delivery: 'pickup', subtotal: 120, shipping: 0, total: 120, createdAt: new Date().toISOString(),
  customer: {name: 'רחל כהן', phone: '0501234567', email: 'rachel@example.com', notes: 'סוד פנימי'}, notes: [{text: 'הערה של הדפוס'}],
  items: [{productId: 'mug-classic', name: 'ספל קלאסי', sku: '1001', quantity: 2, total: 120, options: {color: 'לבן'}}]};

// The customer's mail says what their order page says, and nothing the shop keeps to itself
test('customer emails: order received, ready, design hours and sketch', () => {
  const m = customerOrderEmail(order, {publicUrl, business});
  assert.equal(m.kind, 'customer'); assert.deepEqual(m.to, ['rachel@example.com']);
  assert.match(m.subject, /1042/); assert.ok(m.html.includes(orderLink(publicUrl, order).replace(/&/g, '&amp;')));
  assert.ok(m.html.includes('ספל קלאסי') && m.html.includes(business.address));
  for (const secret of ['סוד פנימי', 'הערה של הדפוס', 'ספק', '/admin']) { assert.ok(!m.html.includes(secret), secret); assert.ok(!m.text.includes(secret), secret); }

  const ready = customerReadyEmail(order, {publicUrl, business});
  // opening hours stay whole in a right-to-left line ("09:30–18:30", not "30:30–18:09")
  assert.match(customerReadyEmail(order, {publicUrl, business: {...business, hours: 'ראשון–חמישי 09:30–18:30'}}).html, /<bdi dir="ltr">09:30–18:30<\/bdi>/);
  assert.match(ready.subject, /מוכנה לאיסוף/); assert.ok(ready.html.includes(business.address));
  assert.match(customerReadyEmail({...order, delivery: 'standard', customer: {...order.customer, address: 'הרצל 1, חולון'}}, {publicUrl, business}).html, /הרצל 1, חולון/);

  const design = {id: 'd1', line: 0, status: 'estimate', token: 'b'.repeat(48), hours: 2, hourly: 100, rounds: []};
  const est = customerDesignEmail(order, design, {publicUrl, business});
  assert.match(est.html, /שעתיים/); assert.match(est.html, /200/); assert.ok(est.html.includes(proofLink(publicUrl, design)));
  const sketch = customerDesignEmail(order, {...design, status: 'proof', rounds: [{files: [], note: 'שתי אפשרויות צבע'}]}, {publicUrl, business});
  assert.match(sketch.subject, /סקיצה 1/); assert.match(sketch.html, /שתי אפשרויות צבע/);
});

test('an order with an email gets the customer mails; one without does not', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dfus-cmail-'));
  Object.assign(process.env, {DATA_DIR: dir, MAIL_TRANSPORT: 'file', ADMIN_USER: 'test-admin', ADMIN_PASSWORD_SHA256: crypto.createHash('sha256').update('test-password').digest('hex'), LEGACY_QUOTE_DIR: path.join(dir, 'legacy')});
  const {server} = await import('../server.mjs');
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`, auth = 'Basic ' + Buffer.from('test-admin:test-password').toString('base64');
  const post = (url, data, admin = false) => fetch(base + url, {method: 'POST', headers: {'Content-Type': 'application/json', ...(admin ? {Authorization: auth} : {})}, body: JSON.stringify(data)});
  const outbox = () => fs.existsSync(path.join(dir, 'mail', 'outbox')) ? fs.readdirSync(path.join(dir, 'mail', 'outbox')).map(f => fs.readFileSync(path.join(dir, 'mail', 'outbox', f), 'utf8')) : [];
  const toBuyer = () => outbox().filter(m => /^To:.*buyer@example\.com/m.test(m));
  const settle = () => new Promise(resolve => setTimeout(resolve, 300));
  try {
    const buy = (key, email) => post('/api/orders', {idempotencyKey: key, consent: true, customer: {name: 'בודקת', phone: '0501234567', email}, items: [{productId: 'mug-classic', quantity: 1, text: 'שלום', options: {}}]}).then(r => r.json());
    const a = await buy('44444444-4444-4444-8444-444444444444', 'buyer@example.com');
    await buy('55555555-5555-4555-8555-555555555555', '');
    await settle();
    assert.equal(toBuyer().length, 1, 'the order received mail');
    assert.equal((await post('/api/admin/orders/status', {id: a.id, status: 'ready'}, true)).status, 200);
    await settle();
    assert.equal(toBuyer().length, 2, 'and the ready mail');
    // switched off in the settings: nothing more goes to customers
    assert.equal((await post('/api/admin/mail', {flags: {customers: false}}, true)).status, 200);
    assert.equal((await post('/api/admin/orders/status', {id: a.id, status: 'in_review'}, true)).status, 200);
    assert.equal((await post('/api/admin/orders/status', {id: a.id, status: 'ready'}, true)).status, 200);
    await settle();
    assert.equal(toBuyer().length, 2);
  } finally {
    await new Promise(resolve => server.close(resolve));
    assert.ok(path.resolve(dir).startsWith(path.resolve(os.tmpdir()) + path.sep));
    fs.rmSync(dir, {recursive: true});
  }
});

// A supplier hands the order to its courier, straight to the customer: the order is ready, the tracking number is kept,
// and the customer hears it once, from the shop, with nothing about the supplier
test('shipped by the supplier: the customer gets the tracking number from the shop', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dfus-ship-'));
  Object.assign(process.env, {DATA_DIR: dir, MAIL_TRANSPORT: 'file', ADMIN_USER: 'test-admin', ADMIN_PASSWORD_SHA256: crypto.createHash('sha256').update('test-password').digest('hex'), LEGACY_QUOTE_DIR: path.join(dir, 'legacy')});
  const {server, jobsTick} = await import('../server.mjs?ship');
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`, auth = 'Basic ' + Buffer.from('test-admin:test-password').toString('base64');
  const post = (url, data, admin = false) => fetch(base + url, {method: 'POST', headers: {'Content-Type': 'application/json', ...(admin ? {Authorization: auth} : {})}, body: JSON.stringify(data)});
  const get = async url => (await fetch(base + url, {headers: {Authorization: auth}})).json();
  const toBuyer = () => (fs.existsSync(path.join(dir, 'mail', 'outbox')) ? fs.readdirSync(path.join(dir, 'mail', 'outbox')) : []).map(f => fs.readFileSync(path.join(dir, 'mail', 'outbox', f), 'utf8')).filter(m => /^To:.*ship@example\.com/m.test(m));
  const settle = () => new Promise(resolve => setTimeout(resolve, 300));
  try {
    const sid = (await (await post('/api/admin/suppliers', {name: 'ספק', city: 'בני ברק', contactName: 'ספק', phone: '050-7001001', email: 'sup@example.com', courier: 'own'}, true)).json()).id;
    assert.equal((await post(`/api/admin/suppliers/${sid}`, {revision: 1, prices: {'mug-classic|': {price: 15}}}, true)).status, 200);
    assert.equal((await post('/api/admin/suppliers/settings', {autoMode: true}, true)).status, 200);
    const order = await (await post('/api/orders', {idempotencyKey: '66666666-6666-4666-8666-666666666666', consent: true, delivery: 'standard', customer: {name: 'בודקת', phone: '0501234567', email: 'ship@example.com', address: 'הרצל 1', city: 'חולון'}, items: [{productId: 'mug-classic', quantity: 2, text: 'שלום', options: {}}]})).json();
    assert.equal((await post('/api/admin/orders/status', {id: order.id, status: 'in_review'}, true)).status, 200);
    const job = (await get('/api/admin/order-suppliers?id=' + order.id)).jobs[0];
    const token = job.link.split('/job/')[1];
    assert.equal((await post('/api/job/' + token, {action: 'accept'})).status, 200);
    await settle(); const before = toBuyer().length;
    // marked by mistake and taken back: the order goes back, and the customer hears nothing
    assert.equal((await post('/api/job/' + token, {action: 'shipped', tracking: 'XX000'})).status, 200);
    assert.equal((await post('/api/job/' + token, {action: 'undo'})).status, 200);
    const back = (await get('/api/admin/requests')).orders.find(o => o.id === order.id);
    assert.deepEqual([back.status, back.tracking ?? null], ['in_review', null]);
    await jobsTick(new Date(Date.now() + 150000)); await settle();
    assert.equal(toBuyer().length, before, 'no mail after the undo');
    assert.equal((await post('/api/job/' + token, {action: 'shipped', tracking: 'RR123456789IL'})).status, 200);
    await settle();
    const entry = (await get('/api/admin/requests')).orders.find(o => o.id === order.id);
    assert.deepEqual([entry.status, entry.tracking], ['ready', 'RR123456789IL']);
    // the mail waits the supplier's two minutes to take the mark back, then the clock sends it, once
    assert.equal(toBuyer().length, before, 'nothing yet');
    await jobsTick(new Date(Date.now() + 150000));
    await jobsTick(new Date(Date.now() + 210000));
    await settle();
    const mails = toBuyer();
    assert.equal(mails.length, before + 1, 'one mail to the customer');
    // the mail's parts are base64: read them as text
    const mail = mails.at(-1).split(/\r?\n\r?\n/).map(part => /^[A-Za-z0-9+/=\s]+$/.test(part.trim()) ? Buffer.from(part.replace(/\s+/g, ''), 'base64').toString('utf8') : part).join('\n');
    assert.ok(mail.includes('RR123456789IL'), 'the tracking number is in the mail');
    assert.ok(mail.includes('יצאה אליכם'));
    assert.ok(!/ספק|sup@example\.com/.test(mail), 'nothing about the supplier');
    // the customer's own view carries the tracking number
    const mine = await (await post('/api/orders/lookup', {id: order.id, token: order.token})).json();
    assert.equal(mine.tracking, 'RR123456789IL');
  } finally {
    await new Promise(resolve => server.close(resolve));
    assert.ok(path.resolve(dir).startsWith(path.resolve(os.tmpdir()) + path.sep));
    fs.rmSync(dir, {recursive: true});
  }
});
