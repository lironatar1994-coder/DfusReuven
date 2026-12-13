import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createMissing} from '../lib/missing.mjs';

test('pages not found are counted (scanners left out), and the shop can redirect or ignore them', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dr-missing-'));
  try {
    const m = createMissing(dir);
    assert.equal(m.record('/old-mugs?ref=x', 'https://www.google.com/search'), true);
    m.record('/old-mugs');
    for (const p of ['/wp-login.php', '/.env', '/xmlrpc.php', '/backup.zip', '/.git/config']) assert.equal(m.record(p), false, p);
    const [first] = m.list().paths;
    assert.equal(first.path, '/old-mugs'); assert.equal(first.count, 2); assert.equal(first.from, 'www.google.com');
    assert.throws(() => m.set({from: '/old-mugs', to: 'https://evil.example/x'}), /רק לדף באתר/);
    assert.throws(() => m.set({from: '/old-mugs', to: '/old-mugs'}), /לדף אחר/);
    m.set({from: '/old-mugs', to: 'https://www.dfusreuven.co.il/category.html?category=mugs'});
    assert.equal(m.redirectFor('/old-mugs'), '/category.html?category=mugs');
    assert.equal(m.list().paths.length, 0, 'a redirected path leaves the list');
    m.record('/typo'); m.set({from: '/typo', ignore: true}); m.record('/typo');
    assert.equal(m.list().paths.length, 0, 'an ignored path stays out');
    m.set({from: '/old-mugs', to: null});
    assert.equal(m.redirectFor('/old-mugs'), '');
    m.flush();
  } finally { fs.rmSync(dir, {recursive: true}); }
});
