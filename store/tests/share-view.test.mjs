import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';

/* A share link to one order line's design (README, "קישור שיתוף לעיצוב"): made in the admin only, it opens that line
   read-only for anyone with the link, shows nothing about the customer, and stops entirely once closed or expired. */
test('share links: admin-made, one line, nothing about the customer, files through the link, closed means closed', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dfus-share-'));
  Object.assign(process.env, {DATA_DIR: dir, MAIL_TRANSPORT: 'file', AUTOMATIONS: 'off', ADMIN_USER: 'test-admin', ADMIN_PASSWORD_SHA256: crypto.createHash('sha256').update('test-password').digest('hex'), LEGACY_QUOTE_DIR: path.join(dir, 'legacy')});
  const {server} = await import('../server.mjs');
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const admin = {Authorization: 'Basic ' + Buffer.from('test-admin:test-password').toString('base64')};
  const post = (url, data, headers = admin) => fetch(base + url, {method: 'POST', headers: {'Content-Type': 'application/json', ...headers}, body: JSON.stringify(data)});
  const jpeg = Buffer.concat([Buffer.from([0xFF, 0xD8, 0xFF, 0xE0]), Buffer.alloc(60)]);
  const upload = async name => (await fetch(base + '/api/uploads', {method: 'POST', headers: {'Content-Type': 'image/jpeg', 'X-File-Name': name}, body: jpeg})).json();
  try {
    const photo = await upload('photo.jpg'), preview = await upload('design.jpg');
    const design = {v: 1, preview, print: {w: 11.5, h: 6, shape: 'rect', turned: false}, layout: 1, bg: '#F3F5F7', cells: [{file: 0, x: 0, y: 0, zoom: 1, fit: 'fill', rotate: 0}], texts: [{text: 'שלום', font: 'rubik', color: '#FFFFFF', size: .2, x: .5, y: .5, effect: 'none'}]};
    const made = await post('/api/orders', {idempotencyKey: '88888888-8888-4888-8888-888888888888', consent: true, delivery: 'standard',
      customer: {name: 'לקוחה פרטית', phone: '050-765-4321', email: 'private@example.com', address: 'רחוב סודי 7', city: 'בני ברק'},
      items: [{productId: 'luggage-tag', quantity: 5, text: 'שלום', options: {color: 'חום כהה', layout: 'cover'}, files: [photo], design}, {productId: 'mug-classic', quantity: 1, text: 'שלום', options: {color: 'לבן', layout: 'cover'}, files: []}]}, {});
    const order = await made.json();
    assert.equal(made.status, 201, order.error);

    assert.equal((await post('/api/admin/orders/share', {id: order.id, line: 0}, {})).status, 401, 'only the admin makes links');
    assert.equal((await post('/api/admin/orders/share', {id: order.id, line: 7})).status, 404);
    const first = await (await post('/api/admin/orders/share', {id: order.id, line: 0})).json();
    assert.match(first.share.token, /^[0-9a-f]{48}$/);
    assert.match(first.share.url, /\/v\/[0-9a-f]{48}$/);
    const days = (Date.parse(first.share.expiresAt) - Date.now()) / 864e5;
    assert.ok(days > 13.9 && days <= 14, 'open for 14 days');
    const again = await (await post('/api/admin/orders/share', {id: order.id, line: 0})).json();
    assert.equal(again.share.token, first.share.token, 'the open link of a line is given again, not a new one each time');
    const link = first.share.token;

    // the page: /v/<link> goes to the product page in its read-only view
    const page = await fetch(`${base}/v/${link}`, {redirect: 'manual'});
    assert.equal(page.status, 302);
    assert.equal(page.headers.get('location'), `/product.html?id=luggage-tag&shared-view=${link}`);
    assert.match(page.headers.get('x-robots-tag'), /noindex/);

    // the data: the line, with its files through the link and no customer, no tokens, no other lines
    const view = await (await fetch(`${base}/api/view/${link}`)).json();
    assert.equal(view.shared, true); assert.equal(view.count, 1); assert.equal(view.item.productId, 'luggage-tag'); assert.equal(view.item.quantity, 5);
    const text = JSON.stringify(view);
    for (const secret of ['לקוחה פרטית', '050-765-4321', 'private@example.com', 'רחוב סודי', order.id, order.token, photo.token, preview.token, 'mug-classic'])
      assert.ok(!text.includes(secret), `the link must not carry ${secret}`);
    assert.equal(view.item.design.preview.url, `/v/${link}/file/${preview.id}`);
    assert.equal(view.item.files[0].url, `/v/${link}/file/${photo.id}`);
    const file = await fetch(base + view.item.files[0].url);
    assert.equal(file.status, 200); assert.equal(file.headers.get('content-type'), 'image/jpeg');
    assert.equal((await fetch(`${base}/v/${link}/file/${'0'.repeat(48)}`)).status, 404, 'only the files of that line');

    // the customer's own order page never sees the shop's links
    const mine = await (await post('/api/orders/lookup', {id: order.id, token: order.token}, {})).json();
    assert.ok(!('viewShares' in mine));

    // closed: the page, the data and the files all stop
    assert.equal((await post('/api/admin/orders/unshare', {id: order.id, token: link})).status, 200);
    assert.equal((await fetch(`${base}/api/view/${link}`)).status, 404);
    assert.notEqual((await fetch(`${base}/v/${link}`, {redirect: 'manual'})).status, 302);
    assert.equal((await fetch(base + view.item.files[0].url)).status, 404);
    assert.equal((await post('/api/admin/orders/unshare', {id: order.id, token: link})).status, 404, 'already closed');
    const fresh = await (await post('/api/admin/orders/share', {id: order.id, line: 0})).json();
    assert.notEqual(fresh.share.token, link, 'a closed link is never opened again; a new one is made');

    assert.equal((await fetch(`${base}/api/view/${'f'.repeat(48)}`)).status, 404, 'a made-up link');
    assert.match(await (await fetch(base + '/robots.txt')).text(), /Disallow: \/v\//);
  } finally {
    await new Promise(resolve => server.close(resolve));
    assert.ok(path.resolve(dir).startsWith(path.resolve(os.tmpdir()) + path.sep));
    fs.rmSync(dir, {recursive: true});
  }
});
