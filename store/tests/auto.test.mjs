import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';

// Automatic mode end to end, with mail written to files: approving an order sends it, a "can't" moves it to the
// backup, and an answer that runs out moves it again (or alerts the shop when nobody is left).
test('automatic mode sends, moves on a decline, and stops at the last supplier', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dfus-auto-'));
  Object.assign(process.env, {DATA_DIR: dir, MAIL_TRANSPORT: 'file', ADMIN_USER: 'test-admin', ADMIN_PASSWORD_SHA256: crypto.createHash('sha256').update('test-password').digest('hex'), LEGACY_QUOTE_DIR: path.join(dir, 'legacy')});
  const {server, jobsTick} = await import('../server.mjs');
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`, auth = 'Basic ' + Buffer.from('test-admin:test-password').toString('base64');
  const post = (url, data, admin = false) => fetch(base + url, {method: 'POST', headers: {'Content-Type': 'application/json', ...(admin ? {Authorization: auth} : {})}, body: JSON.stringify(data)});
  const get = async url => (await fetch(base + url, {headers: {Authorization: auth}})).json();
  const outbox = () => fs.existsSync(path.join(dir, 'mail', 'outbox')) ? fs.readdirSync(path.join(dir, 'mail', 'outbox')) : [];
  try {
    const make = async (name, email, price) => {
      const id = (await (await post('/api/admin/suppliers', {name, city: 'בני ברק', contactName: name, phone: '050-7001001', email, courier: 'own'}, true)).json()).id;
      assert.equal((await post(`/api/admin/suppliers/${id}`, {revision: 1, prices: {'mug-classic|': {price}}}, true)).status, 200);
      return id;
    };
    const a = await make('ספק א׳', 'a@example.com', 15), b = await make('ספק ב׳', 'b@example.com', 17), c = await make('ספק ג׳', '', 16);
    assert.equal((await post('/api/admin/suppliers/settings', {autoMode: true}, true)).status, 200);
    const order = await (await post('/api/orders', {idempotencyKey: '33333333-3333-4333-8333-333333333333', consent: true, customer: {name: 'בודק', phone: '0501234567', email: ''}, items: [{productId: 'mug-classic', quantity: 2, text: 'שלום', options: {}}]})).json();
    // approving the order sends it to the most profitable supplier that has an email
    assert.equal((await post('/api/admin/orders/status', {id: order.id, status: 'in_review'}, true)).status, 200);
    let picks = await get('/api/admin/order-suppliers?id=' + order.id);
    assert.deepEqual(picks.jobs.map(j => [j.supplierName, j.status, j.channel]), [['ספק א׳', 'sent', 'email']]);
    assert.ok(outbox().some(f => f.includes('-job-')));
    // a "can't" moves it to the next one by email (c has no email, so b)
    const t1 = picks.jobs[0].link.split('/job/')[1];
    assert.equal((await post('/api/job/' + t1, {action: 'decline', reason: 'אין מלאי'})).status, 200);
    picks = await get('/api/admin/order-suppliers?id=' + order.id);
    assert.deepEqual(picks.jobs.map(j => [j.supplierName, j.status]), [['ספק ב׳', 'sent'], ['ספק א׳', 'declined']]);
    // b does not answer: it is cancelled, and with nobody left that has email, the shop decides
    let later = Date.now() + 7 * 864e5;
    while (new Date(later).toLocaleDateString('en-US', {timeZone: 'Asia/Jerusalem', weekday: 'short'}) === 'Sat') later += 864e5;
    await jobsTick(new Date(later));
    picks = await get('/api/admin/order-suppliers?id=' + order.id);
    assert.deepEqual(picks.jobs.map(j => [j.supplierName, j.status]), [['ספק ב׳', 'cancelled'], ['ספק א׳', 'declined']]);
    assert.equal(picks.recommendation.candidates.find(x => !x.tried).supplierId, c, 'the supplier without email is offered to the shop');
    await new Promise(resolve => setTimeout(resolve, 300));
    const mails = outbox().map(f => fs.readFileSync(path.join(dir, 'mail', 'outbox', f), 'utf8'));
    assert.ok(mails.some(m => m.includes('b@example.com') && /=\?UTF-8\?B\?/.test(m)), 'b got the job by email');
    assert.ok(mails.some(m => m.includes('a@example.com')), 'a got the job by email');
    assert.ok(mails.filter(m => m.includes('b@example.com')).length >= 2, 'b got the job, and then the note that it is no longer needed');
  } finally {
    await new Promise(resolve => server.close(resolve));
    assert.ok(path.resolve(dir).startsWith(path.resolve(os.tmpdir()) + path.sep));
    fs.rmSync(dir, {recursive: true});
  }
});
