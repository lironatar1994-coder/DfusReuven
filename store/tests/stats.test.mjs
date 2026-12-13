import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createStats, sourceOf} from '../lib/stats.mjs';

test('visit steps count once per tab and day, products once per tab and step, and the source of the visit', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dr-stats-'));
  try {
    const stats = createStats(dir, {now: () => new Date('2026-10-20T10:00:00Z')});
    const a = 'aaaaaaaaaaaaaaaa', b = 'bbbbbbbbbbbbbbbb';
    assert.equal(stats.record({step: 'visit', sid: a, host: 'www.google.com'}), true);
    assert.equal(stats.record({step: 'visit', sid: a, host: 'www.google.com'}), false, 'the same tab again');
    stats.record({step: 'visit', sid: b, host: 'l.instagram.com'});
    stats.record({step: 'product', sid: a, product: 'mug-classic'}); stats.record({step: 'product', sid: a, product: 'business-cards'}); stats.record({step: 'product', sid: a, product: 'mug-classic'});
    stats.record({step: 'cart', sid: a, product: 'mug-classic'}); stats.record({step: 'checkout', sid: a});
    assert.equal(stats.record({step: 'buy', sid: a}), false); assert.equal(stats.record({step: 'visit', sid: 'x'}), false); assert.equal(stats.record({step: 'product', sid: b, product: '../x'}), false);
    const r = stats.range('2026-10-20', '2026-10-20');
    assert.deepEqual(r.steps, {visit: 2, product: 1, cart: 1, checkout: 1});
    assert.deepEqual(r.products['mug-classic'], {views: 1, carts: 1}); assert.equal(r.products['business-cards'].views, 1);
    assert.deepEqual(r.sources.map(s => [s.source, s.visits]), [['search', 1], ['social', 1]]);
    assert.equal(stats.range('2026-10-21', '2026-10-30').steps.visit, 0);
    stats.flush();
    assert.equal(createStats(dir).range('2026-10-01', '2026-10-31').steps.visit, 2, 'kept after a restart');
    stats.record({step: 'search', sid: a, q: 'מגנט למקרר 0501234567'}); stats.record({step: 'search', sid: a, q: 'מגנט למקרר 0501234567'}); stats.record({step: 'search', sid: b, q: 'מגנט  למקרר'});
    assert.deepEqual(stats.range('2026-10-20', '2026-10-20').misses, [{words: 'מגנט למקרר', count: 2}], 'a phone number is dropped; once per tab');
    assert.equal(sourceOf('', ''), 'direct'); assert.equal(sourceOf('wa.me'), 'whatsapp'); assert.equal(sourceOf('example.org', '1'), 'ads'); assert.equal(sourceOf('news.example.org'), 'other');
  } finally { fs.rmSync(dir, {recursive: true}); }
});
