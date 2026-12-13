import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import {createDrafts, cleanDraft} from '../lib/drafts.mjs';

const hex = n => crypto.randomBytes(n).toString('hex');
const state = {method: 'template', template: 'classic', color: '#A8844F', fields: {names: 'נועה ויוסף', date: '2027-03-16'}, touched: true, options: {size: '12x18', paper: 'matte'}, quantity: 200,
  logo: {ref: {id: hex(24), token: hex(24)}, name: 'logo.png'}, uploads: [], files: [{ref: {id: 'bad', token: 'x'}, name: 'x'}], secret: 'not kept'};

// A shared print draft keeps only what the print page needs, and runs out after 60 days
test('drafts: cleaned, saved, read back and expired', () => {
  const clean = cleanDraft(state);
  assert.equal(clean.secret, undefined); assert.deepEqual(clean.files, []); assert.equal(clean.fields.names, 'נועה ויוסף'); assert.equal(clean.logo.name, 'logo.png');
  assert.throws(() => cleanDraft({brief: 'x'.repeat(3000), fields: Object.fromEntries(Array.from({length: 40}, (_, i) => [`f${i}`, 'y'.repeat(2000)]))}), /ארוכה מדי/);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dfus-drafts-'));
  try {
    let t = Date.parse('2026-10-16T10:00:00Z');
    const drafts = createDrafts(dir, {now: () => t});
    const id = drafts.create('wedding-invitations', state);
    assert.match(id, /^[0-9a-f]{16}$/);
    assert.deepEqual(drafts.get(id), {productId: 'wedding-invitations', state: clean});
    assert.throws(() => drafts.get('0'.repeat(16)), /לא נמצאה/);
    t += 61 * 864e5;
    assert.throws(() => drafts.get(id), /פג תוקפה/);
    drafts.create('flyers', state);
    assert.equal(Object.keys(JSON.parse(fs.readFileSync(path.join(dir, 'drafts.json'), 'utf8'))).length, 1, 'the old one is gone');
  } finally { fs.rmSync(dir, {recursive: true}); }
});

test('drafts over HTTP: share a print design, open it by its link', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dfus-drafts-http-'));
  Object.assign(process.env, {DATA_DIR: dir, MAIL_TRANSPORT: 'file', ADMIN_USER: 'test-admin', ADMIN_PASSWORD_SHA256: crypto.createHash('sha256').update('test-password').digest('hex'), LEGACY_QUOTE_DIR: path.join(dir, 'legacy')});
  const {server} = await import('../server.mjs');
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const post = data => fetch(base + '/api/drafts', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(data)});
  try {
    const made = await post({productId: 'wedding-invitations', state});
    assert.equal(made.status, 201);
    const {id} = await made.json();
    const back = await (await fetch(`${base}/api/drafts/${id}`)).json();
    assert.equal(back.productId, 'wedding-invitations'); assert.equal(back.state.fields.names, 'נועה ויוסף'); assert.equal(back.state.secret, undefined);
    assert.equal((await fetch(`${base}/api/drafts/${'0'.repeat(16)}`)).status, 404);
    assert.equal((await post({productId: 'mug-classic', state})).status, 404, 'only print products');
  } finally {
    await new Promise(resolve => server.close(resolve));
    assert.ok(path.resolve(dir).startsWith(path.resolve(os.tmpdir()) + path.sep));
    fs.rmSync(dir, {recursive: true});
  }
});
