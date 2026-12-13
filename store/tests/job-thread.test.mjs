import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';

// A supplier asks on its job page, the shop answers from the order; an invoice that is not the agreed amount is flagged
test('questions on a job, and the invoice against the agreed amount', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dfus-thread-'));
  Object.assign(process.env, {DATA_DIR: dir, MAIL_TRANSPORT: 'file', ADMIN_USER: 'test-admin', ADMIN_PASSWORD_SHA256: crypto.createHash('sha256').update('test-password').digest('hex'), LEGACY_QUOTE_DIR: path.join(dir, 'legacy')});
  const {server} = await import('../server.mjs');
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`, auth = 'Basic ' + Buffer.from('test-admin:test-password').toString('base64');
  const post = (url, data, admin = false) => fetch(base + url, {method: 'POST', headers: {'Content-Type': 'application/json', ...(admin ? {Authorization: auth} : {})}, body: JSON.stringify(data)});
  const get = async url => (await fetch(base + url, {headers: {Authorization: auth}})).json();
  const outbox = () => (fs.existsSync(path.join(dir, 'mail', 'outbox')) ? fs.readdirSync(path.join(dir, 'mail', 'outbox')) : []);
  const settle = () => new Promise(resolve => setTimeout(resolve, 300));
  try {
    const sid = (await (await post('/api/admin/suppliers', {name: 'ספק', city: 'בני ברק', contactName: 'ספק', phone: '050-7001001', email: 'sup@example.com', courier: 'own'}, true)).json()).id;
    assert.equal((await post(`/api/admin/suppliers/${sid}`, {revision: 1, prices: {'mug-classic|': {price: 15}}}, true)).status, 200);
    const order = await (await post('/api/orders', {idempotencyKey: '77777777-7777-4777-8777-777777777777', consent: true, customer: {name: 'בודק', phone: '0501234567', email: ''}, items: [{productId: 'mug-classic', quantity: 2, text: 'שלום', options: {}}]})).json();
    const sent = await (await post('/api/admin/jobs', {orderId: order.id, supplierId: sid, channel: 'link'}, true)).json();
    const job = sent.job || sent.jobs?.[0];
    const token = job.link.split('/job/')[1];
    // the supplier asks; the shop gets an email, and the job shows a question waiting
    assert.equal((await post('/api/job/' + token, {action: 'question', text: 'x'})).status, 400);
    let before = outbox().length;
    const asked = await (await post('/api/job/' + token, {action: 'question', text: 'הקובץ חתוך בצד, להמשיך?'})).json();
    assert.deepEqual(asked.messages.map(m => [m.from, m.text]), [['supplier', 'הקובץ חתוך בצד, להמשיך?']]);
    await settle();
    assert.ok(outbox().length > before && outbox().some(f => f.includes('-jobUpdate-')), 'the shop hears of it');
    let card = (await get('/api/admin/order-suppliers?id=' + order.id)).jobs[0];
    assert.equal(card.flags.question, true);
    // the shop answers from the order: the supplier sees it on its page and gets it by email
    before = outbox().length;
    assert.equal((await post(`/api/admin/jobs/${job.id}/answer`, {text: 'כן, אפשר להמשיך'})).status, 401);
    assert.equal((await post(`/api/admin/jobs/${job.id}/answer`, {text: 'כן, אפשר להמשיך'}, true)).status, 200);
    await settle();
    const page = await (await fetch(base + '/api/job/' + token)).json();
    assert.deepEqual(page.messages.map(m => m.from), ['supplier', 'shop']);
    assert.ok(outbox().slice(before).length >= 1 && fs.readdirSync(path.join(dir, 'mail', 'outbox')).some(f => f.includes('-job-')), 'the answer goes to the supplier by email');
    card = (await get('/api/admin/order-suppliers?id=' + order.id)).jobs[0];
    assert.equal(card.flags.question, false);
    // the invoice: its amount against what was agreed (2 mugs at 15, and the supplier's own courier, 0 here)
    assert.equal((await post('/api/job/' + token, {action: 'accept'})).status, 200);
    const up = amount => fetch(base + '/api/job/' + token + '/invoice', {method: 'POST', headers: {'Content-Type': 'application/pdf', 'X-File-Name': 'inv.pdf', 'X-Invoice-Amount': String(amount)}, body: '%PDF-1.4 x'});
    before = outbox().length;
    const ok = await (await up(card.due)).json();
    assert.equal(ok.invoice.amount, card.due);
    await settle();
    assert.equal(outbox().length, before, 'a matching invoice is quiet');
    const off = await (await up(card.due + 40)).json();
    assert.equal(off.invoice.amount, card.due + 40);
    await settle();
    assert.equal(outbox().length, before + 1, 'a mismatch tells the shop');
    card = (await get('/api/admin/order-suppliers?id=' + order.id)).jobs[0];
    assert.equal(card.flags.invoiceOff, true);
    // nothing of this reaches the customer's view
    const mine = await (await post('/api/orders/lookup', {id: order.id, token: order.token})).json();
    assert.ok(!JSON.stringify(mine).includes('הקובץ חתוך'));
  } finally {
    await new Promise(resolve => server.close(resolve));
    assert.ok(path.resolve(dir).startsWith(path.resolve(os.tmpdir()) + path.sep));
    fs.rmSync(dir, {recursive: true});
  }
});
