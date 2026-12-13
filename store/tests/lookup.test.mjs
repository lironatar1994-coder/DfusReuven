import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';

// A customer finds an order on another phone by its short number and the phone it was placed with
test('order lookup by number and phone', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dfus-lookup-'));
  Object.assign(process.env, {DATA_DIR: dir, MAIL_TRANSPORT: 'file', ADMIN_USER: 'test-admin', ADMIN_PASSWORD_SHA256: crypto.createHash('sha256').update('test-password').digest('hex'), LEGACY_QUOTE_DIR: path.join(dir, 'legacy')});
  const {server} = await import('../server.mjs');
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const post = (url, data) => fetch(base + url, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(data)});
  try {
    const order = await (await post('/api/orders', {idempotencyKey: '66666666-6666-4666-8666-666666666666', consent: true, customer: {name: 'בודקת', phone: '050-123-4567', email: ''}, items: [{productId: 'mug-classic', quantity: 1, text: 'שלום', options: {}}]})).json();
    assert.ok(order.number > 0);
    const found = await post('/api/orders/lookup', {number: `#${order.number}`, phone: '+972 50 123 4567'});
    assert.equal(found.status, 200);
    assert.equal((await found.json()).id, order.id);
    assert.equal((await post('/api/orders/lookup', {number: order.number, phone: '0509999999'})).status, 404, 'the wrong phone');
    assert.equal((await post('/api/orders/lookup', {number: order.number + 1, phone: '0501234567'})).status, 404, 'the wrong number');
    assert.equal((await post('/api/orders/lookup', {number: order.number, phone: '123'})).status, 404, 'too short a phone');
    // the private link still works
    assert.equal((await post('/api/orders/lookup', {id: order.id, token: order.token})).status, 200);
  } finally {
    await new Promise(resolve => server.close(resolve));
    assert.ok(path.resolve(dir).startsWith(path.resolve(os.tmpdir()) + path.sep));
    fs.rmSync(dir, {recursive: true});
  }
});
