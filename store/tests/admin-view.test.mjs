import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';

/* "כך הלקוח ראה" (README, "תצוגת ניהול"): the admin opens the product page on one line of an order, as the customer
   left it. The server hands that line to the admin only; the page and the designer rebuild it read-only. */
test('one order line for the admin view: admin only, the line with its design, nothing about the customer', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dfus-view-'));
  Object.assign(process.env, {DATA_DIR: dir, MAIL_TRANSPORT: 'file', AUTOMATIONS: 'off', ADMIN_USER: 'test-admin', ADMIN_PASSWORD_SHA256: crypto.createHash('sha256').update('test-password').digest('hex'), LEGACY_QUOTE_DIR: path.join(dir, 'legacy')});
  const {server} = await import('../server.mjs');
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const admin = {Authorization: 'Basic ' + Buffer.from('test-admin:test-password').toString('base64')};
  const jpeg = Buffer.concat([Buffer.from([0xFF, 0xD8, 0xFF, 0xE0]), Buffer.alloc(60)]);
  const upload = async name => (await fetch(base + '/api/uploads', {method: 'POST', headers: {'Content-Type': 'image/jpeg', 'X-File-Name': name}, body: jpeg})).json();
  try {
    const photo = await upload('photo.jpg'), preview = await upload('design.jpg');
    const design = {v: 1, preview, print: {w: 11.5, h: 6, shape: 'rect', turned: false}, layout: 1, bg: '#F3F5F7',
      cells: [{file: 0, x: 0, y: .24, zoom: 1, fit: 'fill', rotate: 0}],
      texts: [{text: 'בשבילי נברא העולם', font: 'rubik', color: '#FFFFFF', size: .185, x: .55, y: .7, effect: 'shadow', rotate: -6}]};
    const response = await fetch(base + '/api/orders', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({idempotencyKey: '77777777-7777-4777-8777-777777777777', consent: true, delivery: 'pickup',
      customer: {name: 'בודקת', phone: '050-123-4567', email: ''},
      items: [{productId: 'luggage-tag', quantity: 5, text: 'בשבילי נברא העולם', options: {color: 'חום כהה', layout: 'cover'}, files: [photo], design}, {productId: 'mug-classic', quantity: 1, text: 'שלום', options: {color: 'לבן', layout: 'cover'}, files: []}]})});
    const order = await response.json();
    assert.equal(response.status, 201, order.error);
    const view = (line, headers = admin) => fetch(`${base}/api/admin/orders/view?${new URLSearchParams({id: order.id, line})}`, {headers});

    assert.equal((await view(0, {})).status, 401, 'not signed in');
    const ok = await view(0);
    assert.equal(ok.status, 200);
    const v = await ok.json();
    assert.equal(v.id, order.id); assert.equal(v.number, order.number); assert.equal(v.line, 0); assert.equal(v.count, 2);
    assert.deepEqual(v.lines.map(l => l.productId), ['luggage-tag', 'mug-classic'], 'the other lines, to move between them');
    assert.equal(v.item.options.color, 'חום כהה'); assert.equal(v.item.quantity, 5);
    assert.equal(v.item.design.preview.id, preview.id, 'the very file the customer approved');
    assert.equal(v.item.design.texts[0].rotate, -6);
    assert.equal(v.item.files[0].token, photo.token, 'the photos open with their own tokens');
    assert.ok(!('customer' in v) && !JSON.stringify(v).includes('050-123-4567'), "the customer's details stay out of it");
    assert.equal((await view(2)).status, 404, 'no such line');
    assert.equal((await fetch(`${base}/api/admin/orders/view?id=DR-NOPE&line=0`, {headers: admin})).status, 404, 'no such order');
  } finally {
    await new Promise(resolve => server.close(resolve));
    assert.ok(path.resolve(dir).startsWith(path.resolve(os.tmpdir()) + path.sep));
    fs.rmSync(dir, {recursive: true});
  }
});

// The page side lives in the browser; these are the joints a change to the product page or the designer must keep.
test('the product page and the designer still carry the admin view', () => {
  const store = fs.readFileSync(new URL('../assets/js/store.js', import.meta.url), 'utf8');
  const designer = fs.readFileSync(new URL('../assets/js/designer.js', import.meta.url), 'utf8');
  const admin = fs.readFileSync(new URL('../assets/js/admin.js', import.meta.url), 'utf8');
  assert.match(store, /params\.get\('admin-order'\)/, 'store.js reads ?admin-order');
  assert.match(store, /async function adminViewPage\(\)/);
  assert.match(store, /function editorStateOf\(item\)/, 'gift lines: the designer state rebuilt from order.items[n].design');
  assert.match(store, /const printStateOf = item =>/, 'print lines: the print editor state rebuilt from order.items[n].print');
  assert.match(store, /if \(editing\?\.adminView\) return toast\(/, 'a print line in the view never reaches the cart');
  assert.match(store, /if\(editing\?\.adminView\)throw new Error\(/, 'a gift line in the view never reaches the cart');
  assert.match(store, /if\(!params\.has\('admin-order'\)&&!params\.has\('shared-view'\)\)\{track\('visit'\)/, 'neither the admin nor a share link counts as a visit');
  assert.match(store, /const sharedView = params\.get\('shared-view'\)/, 'store.js reads ?shared-view (a share link)');
  assert.match(designer, /const viewOnly = !!config\.view;/);
  assert.match(designer, /exported = config\.view\.exported/, "the summary starts from the customer's own print file");
  assert.match(admin, /'admin-order': order\.id, 'admin-line': line/, 'admin.js links each order line to the view');
  // the checkout's thank-you screen once broke on a typo ("contsetTimeout"); it must stay a real call
  assert.match(store, /setTimeout\(confetti,250\);content\.innerHTML=/);
});
