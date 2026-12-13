import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import {addWorkingDays, scaleItems, jobChanges} from '../lib/jobs.mjs';

const todayIL = () => new Date().toLocaleDateString('en-CA', {timeZone: 'Asia/Jerusalem'});
const plus = (day, n) => new Date(Date.parse(`${day}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const saturday = day => new Date(`${day}T12:00:00Z`).getUTCDay() === 6;
// the n-th working day from today (Saturday skipped)
const workday = n => { let d = todayIL(), left = n; while (left > 0) { d = plus(d, 1); if (!saturday(d)) left--; } return d; };

test('the supplier price splits over the lines exactly, and an update lists what changed', () => {
  const items = scaleItems([{line: 0, quantity: 3, total: 30, unitPrice: 10}, {line: 1, quantity: 1, total: 15, unitPrice: 15}], 50);
  assert.equal(Math.round(items.reduce((s, i) => s + i.total, 0) * 100), 5000);
  assert.deepEqual(items.map(i => i.total), [33.33, 16.67]);
  const before = [{line: 0, text: 'שלום', files: [{id: 'a', kind: 'print'}]}, {line: 1, kind: 'print', fields: [{label: 'שם', value: 'דנה'}], files: []}];
  const after = [{line: 0, text: 'מזל טוב', files: [{id: 'b', kind: 'print'}]}, {line: 1, kind: 'print', fields: [{label: 'שם', value: 'דנה'}], files: []}];
  assert.deepEqual(jobChanges(before, after), {0: {text: {from: 'שלום', to: 'מזל טוב'}, file: true}});
});

test('supplier price, ready day, updates, standing notes, reorders and pickup hours', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dfus-flow-'));
  Object.assign(process.env, {DATA_DIR: dir, MAIL_TRANSPORT: 'file', ADMIN_USER: 'test-admin', ADMIN_PASSWORD_SHA256: crypto.createHash('sha256').update('test-password').digest('hex'), LEGACY_QUOTE_DIR: path.join(dir, 'legacy')});
  const {server} = await import('../server.mjs?flow');
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`, auth = 'Basic ' + Buffer.from('test-admin:test-password').toString('base64');
  const post = (url, data, admin = false) => fetch(base + url, {method: 'POST', headers: {'Content-Type': 'application/json', ...(admin ? {Authorization: auth} : {})}, body: JSON.stringify(data)});
  const get = async url => (await fetch(base + url, {headers: {Authorization: auth}})).json();
  const outDir = path.join(dir, 'mail', 'outbox');
  const outbox = () => (fs.existsSync(outDir) ? fs.readdirSync(outDir) : []);
  // a mail's parts are base64: read them as text
  const readMail = f => fs.readFileSync(path.join(outDir, f), 'utf8').split(/\r?\n\r?\n/).map(part => /^[A-Za-z0-9+/=\s]+$/.test(part.trim()) ? Buffer.from(part.replace(/\s+/g, ''), 'base64').toString('utf8') : part).join('\n');
  const newMails = before => outbox().filter(f => !before.includes(f));
  const settle = () => new Promise(resolve => setTimeout(resolve, 300));
  const card = async orderId => (await get('/api/admin/order-suppliers?id=' + orderId));
  let key = 0;
  const buy = (phone, extra = {}) => post('/api/orders', {idempotencyKey: `${String(++key).padStart(8, '0')}-8888-4888-8888-888888888888`, consent: true, delivery: 'pickup', customer: {name: 'בודקת', phone, email: '', ...extra}, items: [{productId: 'mug-classic', quantity: 2, text: 'שלום', options: {}}]}).then(r => r.json());
  try {
    // two suppliers: A has its own courier (and an expensive one), B is collected by the shop's courier and is cheaper
    const A = (await (await post('/api/admin/suppliers', {name: 'ספק א', city: 'בני ברק', contactName: 'אבי', phone: '050-7001001', email: 'a@example.com', courier: 'own'}, true)).json()).id;
    const B = (await (await post('/api/admin/suppliers', {name: 'ספק ב', city: 'רמת גן', contactName: 'בני', phone: '050-7001002', email: 'b@example.com', courier: 'ours'}, true)).json()).id;
    assert.equal((await post(`/api/admin/suppliers/${A}`, {revision: 1, details: {courierCost: 60}, prices: {'mug-classic|': {price: 15}}}, true)).status, 200);
    assert.equal((await post(`/api/admin/suppliers/${B}`, {revision: 1, prices: {'mug-classic|': {price: 12}}}, true)).status, 200);

    // standing notes: one for the mug, one for everything; an unknown product is refused
    assert.equal((await post(`/api/admin/suppliers/${A}/rule`, {productId: 'mug-classic', text: 'להדפיס בצד של הידית'})).status, 401);
    assert.equal((await post(`/api/admin/suppliers/${A}/rule`, {productId: 'no-such', text: 'x'}, true)).status, 400);
    assert.equal((await post(`/api/admin/suppliers/${A}/rule`, {productId: 'mug-classic', text: 'להדפיס בצד של הידית'}, true)).status, 200);
    const ruled = await (await post(`/api/admin/suppliers/${A}/rule`, {productId: '', text: 'בלי מדבקות על האריזה'}, true)).json();
    assert.equal(ruled.rules.length, 2);

    // order 1 to A: the notes go with the job, in its email and on its page
    const o1 = await buy('050-1234567', {neededBy: workday(1)});
    let before = outbox();
    const sent = await (await post('/api/admin/jobs', {orderId: o1.id, supplierId: A, channel: 'email'}, true)).json();
    const job1 = sent.job, token1 = job1.link.split('/job/')[1];
    assert.deepEqual(job1.rules.map(r => r.text), ['להדפיס בצד של הידית', 'בלי מדבקות על האריזה']);
    await settle();
    const jobMail = newMails(before).map(readMail).find(m => m.includes('קבוע אצלך'));
    assert.ok(jobMail && jobMail.includes('בלי מדבקות על האריזה'), 'the standing notes are in the job email');
    let page = await (await fetch(`${base}/api/job/${token1}`)).json();
    assert.equal(page.rules.length, 2);

    // the supplier's own price: the same price is refused, a new one waits for the shop, which hears of it with the profit
    assert.equal((await post('/api/job/' + token1, {action: 'offer', price: job1.supplierTotal})).status, 400);
    before = outbox();
    page = await (await post('/api/job/' + token1, {action: 'offer', price: job1.supplierTotal + 10, note: 'הנייר התייקר'})).json();
    assert.deepEqual([page.status, page.offer.price, page.offer.status], ['offered', job1.supplierTotal + 10, 'pending']);
    await settle();
    assert.ok(newMails(before).map(readMail).some(m => m.includes('מציע מחיר אחר') && m.includes('הנייר התייקר')), 'the shop gets the offer');
    let c = (await card(o1.id)).jobs[0];
    assert.equal(c.flags.offer, true);
    assert.ok(Number.isFinite(c.offerProfit) && c.offerProfit < c.wasProfit);
    // the shop takes it: the job is approved at that price, the lines add up to it, and the supplier hears it
    assert.equal((await post(`/api/admin/jobs/${job1.id}/offer-accept`, {})).status, 401);
    before = outbox();
    const took = await (await post(`/api/admin/jobs/${job1.id}/offer-accept`, {}, true)).json();
    c = took.jobs[0];
    assert.deepEqual([c.status, c.supplierTotal, c.offer.status], ['accepted', job1.supplierTotal + 10, 'accepted']);
    assert.equal(Math.round(c.items.reduce((s, i) => s + i.total, 0) * 100), Math.round((job1.supplierTotal + 10) * 100));
    await settle();
    assert.ok(newMails(before).map(readMail).some(m => m.includes('המחיר שלך אושר')), 'the supplier hears its price was taken');
    assert.equal((await post(`/api/admin/jobs/${job1.id}/offer-accept`, {}, true)).status, 409);

    // the ready day: not in the past, not on Saturday; a day after the customer's date is flagged and mailed
    assert.equal((await post('/api/job/' + token1, {action: 'date', readyBy: plus(todayIL(), -1)})).status, 400);
    let sat = plus(todayIL(), 1); while (!saturday(sat)) sat = plus(sat, 1);
    assert.equal((await post('/api/job/' + token1, {action: 'date', readyBy: sat})).status, 400);
    before = outbox();
    page = await (await post('/api/job/' + token1, {action: 'date', readyBy: workday(3)})).json();
    assert.equal(page.readyBy, workday(3));
    c = (await card(o1.id)).jobs[0];
    assert.equal(c.expectedBy, addWorkingDays(workday(3), 1));
    assert.equal(c.flags.missesDate, true);
    await settle();
    assert.ok(newMails(before).map(readMail).some(m => m.includes('שינה את יום המסירה')), 'the shop hears the new day');

    // an update after the job went out: a note is required; the text changes, the supplier approves again
    assert.equal((await post(`/api/admin/jobs/${job1.id}/update`, {note: '', lines: {}}, true)).status, 400);
    before = outbox();
    const upd = await (await post(`/api/admin/jobs/${job1.id}/update`, {note: 'הלקוחה ביקשה טקסט אחר', lines: {0: {text: 'מזל טוב'}}}, true)).json();
    c = upd.jobs[0];
    assert.deepEqual([c.status, c.revision, c.items[0].text], ['sent', 2, 'מזל טוב']);
    assert.deepEqual(c.changes.lines[0].text, {from: 'שלום', to: 'מזל טוב'});
    assert.ok(c.respondBy > new Date().toISOString());
    await settle();
    assert.ok(newMails(before).map(readMail).some(m => m.includes('עדכון לעבודה') && m.includes('מזל טוב')), 'the supplier gets the update');
    page = await (await fetch(`${base}/api/job/${token1}`)).json();
    assert.equal(page.changes.note, 'הלקוחה ביקשה טקסט אחר');
    page = await (await post('/api/job/' + token1, {action: 'accept', readyBy: workday(1)})).json();
    assert.equal(page.status, 'accepted');
    const entry = (await get('/api/admin/requests')).orders.find(o => o.id === o1.id);
    assert.ok(entry.notes.some(n => n.text.includes('הלקוחה ביקשה טקסט אחר')), 'the order keeps a note of the update');
    assert.equal((await post('/api/job/' + token1, {action: 'shipped'})).status, 200);
    assert.equal((await post(`/api/admin/jobs/${job1.id}/update`, {note: 'עוד שינוי', lines: {}}, true)).status, 409);

    // a mark made by mistake is taken back within two minutes, and made again
    page = await (await post('/api/job/' + token1, {action: 'undo'})).json();
    assert.deepEqual([page.status, page.undoUntil], ['accepted', null]);
    assert.equal((await post('/api/job/' + token1, {action: 'undo'})).status, 409);
    page = await (await post('/api/job/' + token1, {action: 'shipped'})).json();
    assert.ok(page.undoUntil > new Date().toISOString());
    // photos of the finished work: on the supplier's page and in the admin, and the shop gets them by email
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
    assert.equal((await fetch(`${base}/api/job/${token1}/photo`, {method: 'POST', headers: {'Content-Type': 'application/pdf'}, body: '%PDF-1.4'})).status, 415);
    before = outbox();
    page = await (await fetch(`${base}/api/job/${token1}/photo`, {method: 'POST', headers: {'Content-Type': 'image/png'}, body: png})).json();
    assert.equal(page.photos.length, 1);
    await settle();
    assert.ok(newMails(before).some(f => readMail(f).includes('צילום של עבודה')), 'the shop gets the photo');
    assert.equal((await fetch(`${base}/api/job/${token1}/photos/${page.photos[0].id}`)).status, 200);
    assert.equal((await fetch(`${base}/api/admin/jobs/${job1.id}/photos/${page.photos[0].id}`)).status, 401);
    assert.equal((await fetch(`${base}/api/admin/jobs/${job1.id}/photos/${page.photos[0].id}`, {headers: {Authorization: auth}})).status, 200);
    page = await (await post('/api/job/' + token1, {action: 'photo-delete', id: page.photos[0].id})).json();
    assert.equal(page.photos.length, 0);
    // the payment shows on the supplier's page once marked
    assert.equal((await post(`/api/admin/jobs/${job1.id}/paid`, {at: todayIL(), method: 'transfer', ref: '4471', amount: 100}, true)).status, 200);
    page = await (await fetch(`${base}/api/job/${token1}`)).json();
    assert.deepEqual([page.paid.method, page.paid.ref, page.paid.amount], ['transfer', '4471', 100]);

    // a reorder by the same customer: A made the last one, so A comes first though B keeps more
    const o2 = await buy('0501234567');
    const rec = (await card(o2.id)).recommendation;
    assert.equal(rec.candidates[0].supplierId, A);
    assert.equal(rec.candidates[0].repeat.number, job1.number);
    assert.ok(rec.candidates.find(x => x.supplierId === B).profit > rec.candidates[0].profit);
    const job2 = (await (await post('/api/admin/jobs', {orderId: o2.id, supplierId: A, channel: 'link'}, true)).json()).job;
    assert.equal(job2.repeatOf.number, job1.number);
    page = await (await fetch(`${base}/api/job/${job2.link.split('/job/')[1]}`)).json();
    assert.equal(page.repeatOf.number, job1.number);

    // another customer to B, collected by the shop's courier: ready with the hours it may come
    const o3 = await buy('052-7654321');
    const job3 = (await (await post('/api/admin/jobs', {orderId: o3.id, supplierId: B, channel: 'link'}, true)).json()).job, token3 = job3.link.split('/job/')[1];
    assert.equal(job3.repeatOf, null);
    assert.equal((await post('/api/job/' + token3, {action: 'accept', readyBy: workday(1)})).status, 200);
    assert.equal((await post('/api/job/' + token3, {action: 'ready', pickup: {day: workday(1), from: '15:00', to: '14:00'}})).status, 400);
    before = outbox();
    page = await (await post('/api/job/' + token3, {action: 'ready', pickup: {day: workday(1), from: '14:00', to: '17:00'}})).json();
    assert.deepEqual([page.status, page.pickup], ['ready', {day: workday(1), from: '14:00', to: '17:00'}]);
    await settle();
    assert.ok(newMails(before).map(readMail).some(m => m.includes('14:00–17:00')), 'the shop gets the pickup hours');
    // the hours can still change after the mark; the shop hears it, and a bad window is refused
    assert.equal(page.supplier.address, 'רמת גן');
    assert.equal((await post('/api/job/' + token3, {action: 'pickup', pickup: {day: workday(1), from: '18:00', to: '17:00'}})).status, 400);
    before = outbox();
    page = await (await post('/api/job/' + token3, {action: 'pickup', pickup: {day: workday(1), from: '15:00', to: '17:00'}})).json();
    assert.deepEqual([page.status, page.pickup.from], ['ready', '15:00']);
    await settle();
    assert.ok(newMails(before).map(readMail).some(m => m.includes('שינה את שעות האיסוף')), 'the shop hears the new hours');
    assert.equal((await post('/api/job/' + token1, {action: 'pickup', pickup: {day: workday(1), from: '15:00', to: '17:00'}})).status, 409);
    // the printed sheet's QR opens the job page
    const qr = await fetch(`${base}/api/job/${token3}/qr.svg`);
    assert.equal(qr.status, 200);
    assert.match(await qr.text(), /^<svg/);
    assert.equal((await fetch(`${base}/api/job/${'0'.repeat(48)}/qr.svg`)).status, 404);

    // a price the shop turns down: the job stops with a thank-you, and that supplier goes last for this order
    const o4 = await buy('053-1112233');
    const job4 = (await (await post('/api/admin/jobs', {orderId: o4.id, supplierId: B, channel: 'link'}, true)).json()).job, token4 = job4.link.split('/job/')[1];
    assert.equal((await post('/api/job/' + token4, {action: 'offer', price: job4.supplierTotal + 50})).status, 200);
    const no = await (await post(`/api/admin/jobs/${job4.id}/offer-decline`, {}, true)).json();
    assert.deepEqual([no.jobs[0].status, no.jobs[0].offer.status], ['cancelled', 'declined']);
    assert.equal(no.recommendation.candidates.at(-1).supplierId, B);
    page = await (await fetch(`${base}/api/job/${token4}`)).json();
    assert.equal(page.offer.status, 'declined');

    // the supplier's own link to all its jobs: its jobs only, no customer details; a new link replaces the old one
    assert.equal((await post(`/api/admin/suppliers/${A}/portal`, {})).status, 401);
    const link = (await (await post(`/api/admin/suppliers/${A}/portal`, {}, true)).json()).link, portal = link.split('/supplier/')[1];
    assert.match(portal, /^[0-9a-f]{48}$/);
    assert.equal((await post(`/api/admin/suppliers/${A}/portal`, {}, true).then(r => r.json())).link, link, 'the same link until it is replaced');
    const html = await fetch(`${base}/supplier/${portal}`);
    assert.equal(html.status, 200);
    assert.match(await html.text(), new RegExp(`/supplier/${portal}/portal\\.js`));
    assert.equal((await fetch(`${base}/supplier/${portal}/portal.js`)).status, 200);
    assert.equal((await fetch(`${base}/assets/js/portal.js`)).status, 404);
    const list = await (await fetch(`${base}/api/supplier/${portal}`)).json();
    assert.deepEqual(list.jobs.map(j => j.number).sort(), [job1.number, job2.number].sort());
    assert.ok(!JSON.stringify(list).includes('בודקת') && !JSON.stringify(list).includes('050-1234567'), 'no customer details');
    page = await (await fetch(`${base}/api/job/${token1}`)).json();
    assert.equal(page.portal, `/supplier/${portal}`);
    const fresh = (await (await post(`/api/admin/suppliers/${A}/portal`, {rotate: true}, true)).json()).link.split('/supplier/')[1];
    assert.notEqual(fresh, portal);
    assert.equal((await fetch(`${base}/api/supplier/${portal}`)).status, 404);
    assert.equal((await fetch(`${base}/supplier/${portal}`)).status, 404);

    // nothing of this reaches the customer
    const mine = await (await post('/api/orders/lookup', {id: o1.id, token: o1.token})).json();
    for (const secret of ['בלי מדבקות', 'ספק', 'הלקוחה ביקשה', 'offer']) assert.ok(!JSON.stringify(mine).includes(secret), secret);
  } finally {
    await new Promise(resolve => server.close(resolve));
    assert.ok(path.resolve(dir).startsWith(path.resolve(os.tmpdir()) + path.sep));
    fs.rmSync(dir, {recursive: true});
  }
});
