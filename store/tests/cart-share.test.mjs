import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';

// A cart shared on WhatsApp: checked like an order, kept under a short link, and opened by whoever gets it
test('a cart is shared under a short link and read back; a bad cart is refused', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dfus-cartshare-'));
  Object.assign(process.env, {DATA_DIR: dir, MAIL_TRANSPORT: 'file', ADMIN_USER: 'test-admin', ADMIN_PASSWORD_SHA256: crypto.createHash('sha256').update('test-password').digest('hex'), LEGACY_QUOTE_DIR: path.join(dir, 'legacy')});
  const {server} = await import('../server.mjs?cartshare');
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const post = (url, data) => fetch(base + url, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(data)});
  try {
    const items = [{id: 'a', productId: 'mug-classic', quantity: 3, options: {}, text: 'לסבתא', files: [], seenPrice: 49}];
    const made = await post('/api/carts', {items});
    assert.equal(made.status, 201);
    const {id} = await made.json();
    assert.match(id, /^[0-9a-f]{16}$/);
    const back = await (await fetch(`${base}/api/carts/${id}`)).json();
    assert.deepEqual(back.lines, [{productId: 'mug-classic', quantity: 3, options: {}, text: 'לסבתא', files: []}], 'only what a cart line needs, without its id or the price it saw');
    assert.equal((await post('/api/carts', {items: [{productId: 'no-such', quantity: 1}]})).status, 400);
    assert.equal((await post('/api/carts', {items: []})).status, 400);
    assert.equal((await fetch(`${base}/api/carts/${'0'.repeat(16)}`)).status, 404);
    // a print design's draft link does not open as a cart, and the other way round
    assert.equal((await fetch(`${base}/api/drafts/${id}`)).status, 404);
  } finally {
    await new Promise(resolve => server.close(resolve));
    assert.ok(path.resolve(dir).startsWith(path.resolve(os.tmpdir()) + path.sep));
    fs.rmSync(dir, {recursive: true});
  }
});
