import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import {designTasks, shopAction, customerAction, approvedFiles} from '../lib/designs.mjs';
import {buildJob} from '../lib/jobs.mjs';

const custom = {kind: 'print', productId: 'business-cards', name: 'כרטיסי ביקור', quantity: 250, options: {}, files: [], print: {method: 'custom', style: 'אלגנטי', brief: 'שם העסק', hourly: 100}};
const sketch = {id: 'f9', token: 't9', name: 'sketch.png', type: 'image/png'};

test('a design moves from the hours to an approved sketch, and the sketch is what the supplier prints', () => {
  const [design] = designTasks([custom, {...custom, print: {method: 'template'}}]);
  assert.equal(design.status, 'new');
  assert.throws(() => shopAction(design, {action: 'estimate', hours: 0.3}), /חצאי שעות/);
  shopAction(design, {action: 'estimate', hours: 2.5});
  assert.deepEqual([design.status, design.hours], ['estimate', 2.5]);
  assert.throws(() => customerAction(design, {action: 'approve'}), /כבר לא פתוחה/);
  customerAction(design, {action: 'hours'});
  assert.equal(design.status, 'working');
  assert.throws(() => shopAction(design, {action: 'proof'}, []), /סקיצה אחת/);
  shopAction(design, {action: 'proof', note: 'גרסה ראשונה'}, [sketch]);
  assert.throws(() => customerAction(design, {action: 'changes', comment: ''}), /מה לשנות/);
  customerAction(design, {action: 'changes', comment: 'פונט גדול יותר'});
  assert.deepEqual([design.status, design.rounds[0].comment], ['changes', 'פונט גדול יותר']);
  shopAction(design, {action: 'proof'}, [{...sketch, id: 'f10'}]);
  customerAction(design, {action: 'approve'});
  assert.deepEqual([design.status, approvedFiles(design).map(f => f.id)], ['approved', ['f10']]);
  assert.throws(() => shopAction(design, {action: 'estimate', hours: 3}), /בשלב הזה/);
  // the job: the approved sketch goes as the print file; the logo line stays with the shop
  const order = {id: 'DR-1', items: [custom, {...custom, productId: 'logo-design', designOnly: true}], designs: [{...design, line: 0}], customer: {}};
  const job = buildJob(order, {lines: [{line: 0, unitPrice: 1, total: 250}], carrier: 'ours', destination: 'shop', supplierTotal: 250, shippingCost: 0, arrival: '2027-01-01'}, {supplier: {id: 's1'}, business: {name: 'דפוס ראובן'}});
  assert.equal(job.items.length, 1);
  assert.deepEqual(job.items[0].files, [{id: 'f10', kind: 'print', name: 'design-1'}]);
});

test('HTTP: the design page, the admin screen and the order view', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dfus-design-test-'));
  process.env.DATA_DIR = dir; process.env.ADMIN_USER = 'test-admin'; process.env.ADMIN_PASSWORD_SHA256 = crypto.createHash('sha256').update('test-password').digest('hex');
  process.env.LEGACY_QUOTE_DIR = path.join(dir, 'legacy'); process.env.AUTOMATIONS = 'off';
  const {server} = await import('../server.mjs');
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`, auth = 'Basic ' + Buffer.from('test-admin:test-password').toString('base64');
  const post = (url, data, admin = false) => fetch(base + url, {method: 'POST', headers: {'Content-Type': 'application/json', ...(admin ? {Authorization: auth} : {})}, body: JSON.stringify(data)});
  const getJson = async (url, admin = false) => (await fetch(base + url, admin ? {headers: {Authorization: auth}} : {})).json();
  try {
    const card = {id: 'a', productId: 'business-cards', quantity: 250, options: {sides: '1'}, files: [], print: {method: 'custom', style: 'אלגנטי', brief: 'שם העסק ומספר טלפון'}};
    const logo = {id: 'b', productId: 'logo-design', quantity: 1, options: {package: 'brand'}, files: [], print: {method: 'custom', style: 'נקי ומודרני', brief: 'לוגו לסטודיו'}};
    // the logo has no print price; graphic work is by the hour
    const quoted = await (await post('/api/quote', {items: [card, logo]})).json();
    assert.deepEqual([quoted.total, quoted.items[1].designOnly, quoted.items[1].total], [100, true, 0]);
    assert.equal((await post('/api/quote', {items: [{...logo, print: {method: 'upload'}}]})).status, 400);
    const order = await (await post('/api/orders', {items: [card, logo], customer: {name: 'רחל כהן', phone: '0501234567', email: ''}, consent: true, idempotencyKey: '22222222-2222-4222-8222-222222222222'})).json();
    assert.equal(order.designs?.length, 2, JSON.stringify(order));
    const [token] = order.designs.map(d => d.token);
    // the admin's list, a design with no customer approval yet
    const list = (await getJson('/api/admin/designs', true)).designs;
    assert.equal((await fetch(base + '/api/admin/designs')).status, 401);
    const id = list.find(d => d.token === token).id;
    assert.equal((await post(`/api/admin/designs/${id}`, {action: 'estimate', hours: 3}, true)).status, 200);
    let view = await getJson(`/api/proof/${token}`);
    assert.deepEqual([view.status, view.cost, view.product, view.history, view.token], ['estimate', 300, 'כרטיסי ביקור', undefined, undefined]);
    view = await (await post(`/api/proof/${token}`, {action: 'hours'})).json();
    assert.equal(view.status, 'working');
    // a sketch: uploaded like any file, sent from the admin
    const png = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), Buffer.alloc(32)]);
    const up = await (await fetch(base + '/api/uploads', {method: 'POST', headers: {'Content-Type': 'image/png', 'X-File-Name': 'sketch.png'}, body: png})).json();
    assert.equal((await post(`/api/admin/designs/${id}`, {action: 'proof', files: [{id: up.id, token: 'wrong'}]}, true)).status, 400);
    assert.equal((await post(`/api/admin/designs/${id}`, {action: 'proof', files: [{id: up.id, token: up.token}], note: 'שתי אפשרויות'}, true)).status, 200);
    view = await (await post(`/api/proof/${token}`, {action: 'approve'})).json();
    assert.deepEqual([view.status, view.rounds[0].files[0].id, view.rounds[0].note], ['approved', up.id, 'שתי אפשרויות']);
    assert.equal((await post(`/api/proof/${token}`, {action: 'approve'})).status, 409);
    // the pages: the design page under its link only
    assert.equal((await fetch(`${base}/proof/${token}`)).status, 200);
    assert.equal((await fetch(`${base}/proof/${'0'.repeat(48)}`)).status, 404);
    assert.equal((await fetch(`${base}/proof.html`)).status, 404);
    assert.equal((await fetch(`${base}/api/proof/${'0'.repeat(48)}`)).status, 404);
    // the customer's order: the design's status and link, no inner history
    const seen = await (await post('/api/orders/lookup', {id: order.id, token: order.token})).json();
    assert.deepEqual(seen.designs.map(d => d.status), ['approved', 'new']);
    assert.equal(seen.designs[0].history, undefined);
  } finally {
    await new Promise(resolve => server.close(resolve));
    fs.rmSync(dir, {recursive: true, force: true});
  }
});
