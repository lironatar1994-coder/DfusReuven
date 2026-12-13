import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import {encrypt, createPush} from '../lib/webpush.mjs';

test('the message body is encrypted exactly as RFC 8291 section 5 shows', () => {
  const body = encrypt('When I grow up, I want to be a watermelon', {p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4', auth: 'BTBZMqHH6r4Tts7J_aSIgg'},
    {salt: Buffer.from('DGv6ra1nlYgDCS1FRnbzlw', 'base64url'), senderPrivate: 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw'});
  assert.equal(body.toString('base64url'), 'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN');
});

test('keys are made once, the VAPID signature checks out, and a device the push service dropped is removed', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dr-push-'));
  try {
    const sent = [];
    const push = createPush(dir, {subject: 'https://shop.example', send: async (url, options) => { sent.push({url, options}); return {status: url.endsWith('gone') ? 410 : 201}; }});
    assert.equal(createPush(dir).publicKey, push.publicKey, 'the same keys after a restart');
    const device = () => { const ecdh = crypto.createECDH('prime256v1'); ecdh.generateKeys(); return {p256dh: ecdh.getPublicKey().toString('base64url'), auth: crypto.randomBytes(16).toString('base64url')}; };
    push.subscribe({endpoint: 'https://push.example/one', keys: device()}, 'אנדרואיד');
    push.subscribe({endpoint: 'https://push.example/gone', keys: device()}, 'מחשב');
    assert.equal(push.subscribe({endpoint: 'https://push.example/one', keys: device()}), 2, 'the same device again replaces itself');
    assert.throws(() => push.subscribe({endpoint: 'http://push.example/x', keys: device()}), /המכשיר לא נרשם/);
    assert.equal(await push.notify({title: 'הזמנה חדשה'}), 1);
    assert.equal(sent.length, 2); assert.equal(push.count, 1);
    const {headers, body} = sent[0].options;
    assert.equal(headers['Content-Encoding'], 'aes128gcm'); assert.ok(body.length > 86);
    const [, token, key] = headers.Authorization.match(/^vapid t=([^,]+), k=(.+)$/);
    assert.equal(key, push.publicKey);
    const [h, c, sig] = token.split('.');
    assert.equal(JSON.parse(Buffer.from(c, 'base64url')).aud, 'https://push.example');
    const pub = Buffer.from(key, 'base64url');
    const verifyKey = crypto.createPublicKey({format: 'jwk', key: {kty: 'EC', crv: 'P-256', x: pub.subarray(1, 33).toString('base64url'), y: pub.subarray(33).toString('base64url')}});
    assert.ok(crypto.verify('sha256', Buffer.from(`${h}.${c}`), {key: verifyKey, dsaEncoding: 'ieee-p1363'}, Buffer.from(sig, 'base64url')));
    sent.length = 0;
    await push.notify({title: 'בדיקה'}, {only: 'https://push.example/none'});
    assert.equal(sent.length, 0, 'a test goes only to the device that asked');
    assert.equal(push.unsubscribe('https://push.example/one'), 0);
    assert.equal(fs.statSync(path.join(dir, 'push.json')).isFile(), true);
  } finally { fs.rmSync(dir, {recursive: true}); }
});

test('a device chooses what it gets: kinds it muted never come, quiet hours hold all but urgent news, and only its own person may change that', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dr-push-'));
  try {
    const sent = [];
    let clock = new Date('2026-10-20T20:30:00Z'); // 23:30 in Israel
    const push = createPush(dir, {send: async url => { sent.push(url); return {status: 201}; }, now: () => clock});
    const device = () => { const ecdh = crypto.createECDH('prime256v1'); ecdh.generateKeys(); return {p256dh: ecdh.getPublicKey().toString('base64url'), auth: crypto.randomBytes(16).toString('base64url')}; };
    push.subscribe({endpoint: 'https://push.example/noa', keys: device()}, 'אייפון', {user: 'noa', staff: true});
    assert.deepEqual(push.prefs('https://push.example/noa'), {mute: [], quiet: null});
    assert.throws(() => push.prefs('https://push.example/noa', {mute: []}, {username: 'dan', owner: false}), /לא רשום/, 'someone else cannot change it');
    assert.deepEqual(push.prefs('https://push.example/noa', {mute: ['suppliers', 'nonsense'], quiet: {from: '22:00', to: '07:00'}}, {username: 'noa', owner: false}), {mute: ['suppliers'], quiet: {from: '22:00', to: '07:00'}});
    const all = {filter: () => true};
    await push.notify({kind: 'orders', title: 'הזמנה חדשה'}, all); assert.equal(sent.length, 0, 'quiet at 23:30');
    await push.notify({kind: 'system', urgent: true, title: 'האתר לא עונה'}, all); assert.equal(sent.length, 1, 'urgent comes through');
    clock = new Date('2026-10-20T07:00:00Z'); // 10:00
    await push.notify({kind: 'orders', title: 'הזמנה חדשה'}, all); assert.equal(sent.length, 2);
    await push.notify({kind: 'suppliers', title: 'ספק ענה'}, all); assert.equal(sent.length, 2, 'a muted kind never comes');
    assert.deepEqual(push.prefs('https://push.example/noa', {quiet: {from: '9:00', to: '07:00'}}), {mute: [], quiet: null}, 'a bad time is no quiet hours');
  } finally { fs.rmSync(dir, {recursive: true, force: true}); }
});

test('a customer\'s device is kept once per order in its own book, and dropped when the order closes', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dr-push-'));
  try {
    const sent = [];
    const shop = createPush(dir), customers = createPush(dir, {file: 'push-customers.json', max: 2000, send: async url => { sent.push(url); return {status: 201}; }});
    assert.notEqual(shop.publicKey, customers.publicKey, 'separate keys: a customer never hears the shop\'s news');
    const keys = (() => { const ecdh = crypto.createECDH('prime256v1'); ecdh.generateKeys(); return {p256dh: ecdh.getPublicKey().toString('base64url'), auth: crypto.randomBytes(16).toString('base64url')}; })();
    customers.subscribe({endpoint: 'https://push.example/phone', keys}, '', {order: 'A'});
    assert.equal(customers.subscribe({endpoint: 'https://push.example/phone', keys}, '', {order: 'B'}), 2, 'the same phone for two orders');
    await customers.notify({title: 'הזמנה #1 מוכנה'}, {filter: s => s.order === 'A'}); assert.equal(sent.length, 1);
    customers.drop(s => s.order === 'A'); assert.equal(customers.count, 1);
    assert.equal(shop.count, 0);
  } finally { fs.rmSync(dir, {recursive: true, force: true}); }
});
