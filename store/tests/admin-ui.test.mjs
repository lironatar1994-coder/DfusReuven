import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import {createStorage, numberOrders, nextOrderNumber, ORDER_NUMBER_START} from '../lib/store.mjs';
import {qrMatrix, qrSvg, rsDivisor, rsRemainder, formatBits, versionBits, alignmentPositions, gfMul, blockLayout, maskAt} from '../lib/qr.mjs';
import {crc32, zip, imageSize} from '../lib/files.mjs';
import {jobFlags} from '../lib/jobs.mjs';

/* ---------- short order numbers ---------- */
test('orders get short numbers: new ones count up, old ones are numbered by time, the same on every start', () => {
  const orders = {
    'DR-C': {id: 'DR-C', createdAt: '2026-10-15T10:00:00.000Z'},
    'DR-A': {id: 'DR-A', createdAt: '2026-10-14T09:00:00.000Z'},
    'DR-B2': {id: 'DR-B2', createdAt: '2026-10-14T12:00:00.000Z'},
    'DR-B1': {id: 'DR-B1', createdAt: '2026-10-14T12:00:00.000Z'},
  };
  const again = structuredClone(orders);
  assert.equal(nextOrderNumber({}), ORDER_NUMBER_START);
  assert.equal(numberOrders(orders), 4);
  assert.deepEqual(Object.values(orders).sort((a, b) => a.number - b.number).map(o => o.id), ['DR-A', 'DR-B1', 'DR-B2', 'DR-C'], 'by time, then by id');
  assert.equal(orders['DR-A'].number, ORDER_NUMBER_START);
  numberOrders(again);
  assert.deepEqual(Object.fromEntries(Object.values(again).map(o => [o.id, o.number])), Object.fromEntries(Object.values(orders).map(o => [o.id, o.number])), 'deterministic');
  assert.equal(numberOrders(orders), 0, 'numbers are never given twice');
  assert.equal(nextOrderNumber(orders), ORDER_NUMBER_START + 4);
  // an order without a number next to numbered ones gets the next free number, and existing numbers never move
  orders['DR-D'] = {id: 'DR-D', createdAt: '2026-10-01T00:00:00.000Z'};
  numberOrders(orders);
  assert.equal(orders['DR-D'].number, ORDER_NUMBER_START + 4); assert.equal(orders['DR-A'].number, ORDER_NUMBER_START);
  assert.ok(ORDER_NUMBER_START < 1001, 'order numbers stay apart from supplier job numbers (1001 and up)');

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dfus-numbers-'));
  try {
    fs.writeFileSync(path.join(dir, 'store.json'), JSON.stringify({uploads: {}, contacts: {}, subscriptions: {}, orders: {'DR-Y': {id: 'DR-Y', createdAt: '2026-10-02T00:00:00Z'}, 'DR-X': {id: 'DR-X', createdAt: '2026-10-01T00:00:00Z'}}}));
    const loaded = createStorage(dir);
    assert.deepEqual([loaded.state.orders['DR-X'].number, loaded.state.orders['DR-Y'].number], [ORDER_NUMBER_START, ORDER_NUMBER_START + 1], 'numbered when the data loads');
    assert.ok(!JSON.parse(fs.readFileSync(path.join(dir, 'store.json'), 'utf8')).orders['DR-X'].number, 'loading alone does not rewrite the file');
    loaded.save();
    assert.equal(createStorage(dir).state.orders['DR-Y'].number, ORDER_NUMBER_START + 1);
  } finally { fs.rmSync(dir, {recursive: true}); }
});

/* ---------- QR codes ---------- */
test('QR: Reed-Solomon, format and version bits match the standard\'s worked examples', () => {
  // "HELLO WORLD" at 1-M (thonky.com walk-through) and "01234567" at 1-M (ISO/IEC 18004 annex I)
  assert.deepEqual(rsRemainder([32, 91, 11, 120, 209, 114, 220, 77, 67, 64, 236, 17, 236, 17, 236, 17], rsDivisor(10)), [196, 35, 39, 119, 235, 215, 231, 226, 93, 23]);
  assert.deepEqual(rsRemainder([16, 32, 12, 86, 97, 128, 236, 17, 236, 17, 236, 17, 236, 17, 236, 17], rsDivisor(10)), [165, 36, 212, 193, 237, 54, 199, 135, 44, 85]);
  assert.equal(formatBits('M', 0), 0b101010000010010);
  assert.equal(formatBits('L', 0), 0b111011111000100);
  assert.equal(formatBits('H', 0), 0b001011010001001);
  assert.equal(versionBits(7), 0b000111110010010100);
  assert.deepEqual([2, 3, 6, 7, 8, 9, 10].map(alignmentPositions), [[6, 18], [6, 22], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50]]);
});

// An independent reader: finds the level and mask from the format bits, unmasks, reads the codewords back, checks
// every Reed-Solomon block and decodes the byte segment.
const ALIGN = {2: [6, 18], 3: [6, 22], 4: [6, 26], 5: [6, 30], 6: [6, 34], 7: [6, 22, 38], 8: [6, 24, 42], 9: [6, 26, 46], 10: [6, 28, 50]};
function readQr(m) {
  const size = m.length, version = (size - 17) / 4, at = (x, y) => m[y][x];
  // finder patterns: a dark 7×7 ring with a 3×3 centre, at three corners
  for (const [ox, oy] of [[0, 0], [size - 7, 0], [0, size - 7]]) for (let y = 0; y < 7; y++) for (let x = 0; x < 7; x++) {
    const d = Math.max(Math.abs(x - 3), Math.abs(y - 3));
    assert.equal(at(ox + x, oy + y), d !== 2, `finder at ${ox},${oy}`);
  }
  assert.equal(at(8, size - 8), true, 'the dark module');
  let raw = 0;
  const first = [[8, 0], [8, 1], [8, 2], [8, 3], [8, 4], [8, 5], [8, 7], [8, 8], [7, 8], [5, 8], [4, 8], [3, 8], [2, 8], [1, 8], [0, 8]];
  first.forEach(([x, y], i) => { if (at(x, y)) raw |= 1 << i; });
  let second = 0;
  for (let i = 0; i < 8; i++) if (at(size - 1 - i, 8)) second |= 1 << i;
  for (let i = 8; i < 15; i++) if (at(8, size - 15 + i)) second |= 1 << i;
  assert.equal(raw, second, 'both copies of the format bits agree');
  const info = raw ^ 0x5412, level = {1: 'L', 0: 'M', 3: 'Q', 2: 'H'}[info >>> 13], mask = (info >>> 10) & 7;
  let check = (info >>> 10) << 10;
  for (let i = 14; i >= 10; i--) if (check >>> i & 1) check ^= 0x537 << (i - 10);
  assert.equal(check, info & 0x3ff, 'format bits are a valid BCH code');
  // which modules carry data
  const fixed = Array.from({length: size}, () => new Array(size).fill(false)), mark = (x, y) => { if (x >= 0 && y >= 0 && x < size && y < size) fixed[y][x] = true; };
  for (let i = 0; i < size; i++) { mark(6, i); mark(i, 6); }
  for (let y = 0; y < 9; y++) for (let x = 0; x < 9; x++) mark(x, y);
  for (let y = 0; y < 9; y++) for (let x = 0; x < 8; x++) mark(size - 1 - x, y);
  for (let y = 0; y < 8; y++) for (let x = 0; x < 9; x++) mark(x, size - 1 - y);
  const align = ALIGN[version] || [];
  for (const ax of align) for (const ay of align) {
    if ((ax === 6 && ay === 6) || (ax === 6 && ay === align.at(-1)) || (ax === align.at(-1) && ay === 6)) continue;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) mark(ax + dx, ay + dy);
  }
  if (version >= 7) for (let i = 0; i < 6; i++) for (let j = 0; j < 3; j++) { mark(size - 11 + j, i); mark(i, size - 11 + j); }
  const bits = [];
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    const up = ((right + 1) & 2) === 0;
    for (let v = 0; v < size; v++) for (let j = 0; j < 2; j++) {
      const x = right - j, y = up ? size - 1 - v : v;
      if (!fixed[y][x]) bits.push(at(x, y) !== maskAt(mask, x, y) ? 1 : 0);
    }
  }
  const {blocks: count, ecc, total} = blockLayout(version, level);
  const codewords = [];
  for (let i = 0; i + 8 <= bits.length && codewords.length < total; i += 8) codewords.push(bits.slice(i, i + 8).reduce((a, b) => a << 1 | b, 0));
  const short = count - total % count, shortLen = Math.floor(total / count), blocks = Array.from({length: count}, () => []);
  let k = 0;
  for (let i = 0; i <= shortLen; i++) for (let j = 0; j < count; j++) if (!(i === shortLen - ecc && j < short)) blocks[j].push(codewords[k++]);
  const data = [];
  blocks.forEach((block, j) => {
    const len = j < short ? shortLen : shortLen + 1;
    assert.equal(block.length, len, 'block length');
    // the codeword polynomial vanishes at α^0 … α^(ecc-1)
    for (let r = 0, root = 1; r < ecc; r++, root = gfMul(root, 2)) assert.equal(block.reduce((s, c) => gfMul(s, root) ^ c, 0), 0, `syndrome ${r} of block ${j}`);
    data.push(...block.slice(0, len - ecc));
  });
  const stream = data.flatMap(b => [7, 6, 5, 4, 3, 2, 1, 0].map(i => b >>> i & 1)), take = n => { const v = stream.splice(0, n).reduce((a, b) => a << 1 | b, 0); return v; };
  assert.equal(take(4), 0b0100, 'byte mode');
  const length = take(version < 10 ? 8 : 16);
  return {version, level, mask, text: new TextDecoder().decode(Uint8Array.from({length}, () => take(8)))};
}

test('QR: the symbol for a ticket link reads back, in every size used', () => {
  const texts = ['https://www.dfusreuven.co.il/admin#DR-MV9HTHMX-7763DE', 'A', 'הזמנה #124',
    'https://www.dfusreuven.co.il/admin#DR-' + 'X'.repeat(82), 'x'.repeat(170), 'y'.repeat(213)];
  const versions = [];
  for (const text of texts) {
    const qr = qrMatrix(text);
    assert.equal(qr.size, qr.version * 4 + 17);
    const back = readQr(qr.modules);
    assert.deepEqual([back.text, back.level, back.mask, back.version], [text, 'M', qr.mask, qr.version]);
    versions.push(qr.version);
  }
  assert.deepEqual(versions, [4, 1, 2, 7, 9, 10]);
  for (let mask = 0; mask < 8; mask++) assert.equal(readQr(qrMatrix('mask test', {mask}).modules).mask, mask);
  assert.throws(() => qrMatrix('z'.repeat(214)), RangeError);
  const svg = qrSvg('A');
  assert.match(svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="0 0 29 29"/);
});

/* ---------- ZIP and image sizes ---------- */
test('ZIP: stored files with the right CRC, UTF-8 names and a central directory', () => {
  assert.equal(crc32(Buffer.from('123456789')), 0xcbf43926);
  const a = crypto.randomBytes(5000), b = Buffer.from('שלום');
  if (zlib.crc32) assert.equal(crc32(a), zlib.crc32(a));
  const file = zip([{name: '1001-1-print-1.jpg', data: a}, {name: 'קובץ.txt', data: b}], new Date('2026-10-15T09:30:00Z'));
  const entries = [];
  for (let at = 0; file.readUInt32LE(at) === 0x04034b50;) {
    const nameLength = file.readUInt16LE(at + 26), size = file.readUInt32LE(at + 18), name = file.toString('utf8', at + 30, at + 30 + nameLength);
    const data = file.subarray(at + 30 + nameLength, at + 30 + nameLength + size);
    assert.equal(file.readUInt16LE(at + 8), 0, 'stored'); assert.equal(file.readUInt16LE(at + 6) & 0x800, 0x800, 'UTF-8 name');
    assert.equal(file.readUInt32LE(at + 14), crc32(data));
    assert.equal(file.readUInt16LE(at + 10) >>> 11, 12, 'the time is Israel time');
    entries.push([name, data]);
    at += 30 + nameLength + size;
  }
  assert.deepEqual(entries.map(([name]) => name), ['1001-1-print-1.jpg', 'קובץ.txt']);
  assert.ok(entries[0][1].equals(a) && entries[1][1].equals(b));
  const end = file.length - 22;
  assert.equal(file.readUInt32LE(end), 0x06054b50); assert.equal(file.readUInt16LE(end + 10), 2);
  const dirAt = file.readUInt32LE(end + 16);
  assert.equal(file.readUInt32LE(dirAt), 0x02014b50); assert.equal(file.readUInt32LE(dirAt + 42), 0, 'first entry offset');
});

test('image sizes come from the PNG, JPEG or WebP header', () => {
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aB9sAAAAASUVORK5CYII=', 'base64');
  assert.deepEqual(imageSize(png), {w: 1, h: 1});
  // SOI, an APP0 segment, then a baseline frame of 200×100
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0x4a, 0x46, 0xff, 0xc0, 0x00, 0x11, 0x08, 0x00, 0x64, 0x00, 0xc8, 0x03, 0x01, 0x22, 0x00, 0x02, 0x11, 0x01, 0x03, 0x11, 0x01, 0xff, 0xd9]);
  assert.deepEqual(imageSize(jpeg), {w: 200, h: 100});
  const webp = Buffer.alloc(30); webp.write('RIFF', 0); webp.write('WEBPVP8X', 8); webp.writeUIntLE(1199, 24, 3); webp.writeUIntLE(799, 27, 3);
  assert.deepEqual(imageSize(webp), {w: 1200, h: 800});
  assert.equal(imageSize(Buffer.from('not an image at all, really')), null);
});

/* ---------- supplier payments: one rule everywhere ---------- */
test('a job counts as "not paid yet" from the supplier\'s approval until it is marked paid', () => {
  assert.equal(jobFlags({status: 'sent'}).unpaid, false);
  for (const status of ['accepted', 'shipped', 'ready', 'done']) assert.equal(jobFlags({status, paid: null}).unpaid, true, status);
  assert.equal(jobFlags({status: 'accepted', paid: {at: '2026-10-15', amount: 30}}).unpaid, false);
  for (const status of ['declined', 'cancelled']) assert.equal(jobFlags({status}).unpaid, false, status);
});

/* ---------- HTTP: the order number, the QR route, the job's ZIP and pixel sizes ---------- */
test('HTTP: a new order gets the next number; the ticket QR and the job ZIP are served', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dfus-adminui-'));
  process.env.DATA_DIR = dir; process.env.LEGACY_QUOTE_DIR = path.join(dir, 'legacy');
  process.env.ADMIN_USER = 'test-admin'; process.env.ADMIN_PASSWORD_SHA256 = crypto.createHash('sha256').update('test-password').digest('hex');
  // an order from before the numbers: it gets the first one when the data loads
  fs.writeFileSync(path.join(dir, 'store.json'), JSON.stringify({uploads: {}, contacts: {}, subscriptions: {}, orders: {'DR-OLD': {id: 'DR-OLD', token: 't', createdAt: '2026-10-01T08:00:00.000Z', status: 'completed', customer: {name: 'ותיק', phone: '0501234567'}, items: [], total: 0}}}));
  const {server} = await import('../server.mjs');
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`, auth = 'Basic ' + Buffer.from('test-admin:test-password').toString('base64');
  const post = (url, data, admin = false) => fetch(base + url, {method: 'POST', headers: {'Content-Type': 'application/json', ...(admin ? {Authorization: auth} : {})}, body: JSON.stringify(data)});
  try {
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aB9sAAAAASUVORK5CYII=', 'base64');
    const file = await (await fetch(base + '/api/uploads', {method: 'POST', headers: {'Content-Type': 'image/png', 'X-File-Name': 'photo.png'}, body: png})).json();
    const item = {productId: 'mug-classic', quantity: 2, text: '', files: [{id: file.id, token: file.token}], options: {color: 'לבן'}};
    const order = await (await post('/api/orders', {items: [item], customer: {name: 'בודק', phone: '0501234567', email: ''}, consent: true, idempotencyKey: '22222222-2222-4222-8222-222222222222'})).json();
    assert.equal(order.number, ORDER_NUMBER_START + 1, 'after the order from before');
    const inbox = await (await fetch(base + '/api/admin/requests', {headers: {Authorization: auth}})).json();
    assert.deepEqual(inbox.orders.map(o => o.number).sort(), [ORDER_NUMBER_START, ORDER_NUMBER_START + 1]);
    // the QR: admin only, an SVG, limited length
    assert.equal((await fetch(base + '/api/admin/qr?text=x')).status, 401);
    const qr = await fetch(base + '/api/admin/qr?text=' + encodeURIComponent(`${base}/admin#${order.id}`), {headers: {Authorization: auth}});
    assert.equal(qr.status, 200); assert.match(qr.headers.get('content-type'), /image\/svg\+xml/); assert.match(await qr.text(), /<svg[^>]+viewBox/);
    assert.equal((await fetch(base + '/api/admin/qr?text=' + 'x'.repeat(201), {headers: {Authorization: auth}})).status, 400);
    // a job with the photo: the page shows its pixel size, and every file comes in one ZIP
    const supplierId = (await (await post('/api/admin/suppliers', {name: 'ספק', city: 'בני ברק', contactName: 'יוסי', phone: '050-7001001', courier: 'own'}, true)).json()).id;
    assert.equal((await post('/api/admin/suppliers/' + supplierId, {revision: 1, prices: {'mug-classic|': {price: 16}}}, true)).status, 200);
    const job = (await (await post('/api/admin/jobs', {orderId: order.id, supplierId, channel: 'link'}, true)).json()).job;
    const token = job.link.split('/job/')[1];
    const view = await (await fetch(base + '/api/job/' + token)).json();
    assert.deepEqual(view.items[0].files.map(f => [f.kind, f.w, f.h]), [['photo', 1, 1]]);
    assert.ok(!JSON.stringify(view).includes(String(order.id)), 'the supplier still never sees the order');
    const zipped = await fetch(base + '/api/job/' + token + '/files.zip');
    assert.equal(zipped.status, 200); assert.equal(zipped.headers.get('content-type'), 'application/zip');
    assert.match(zipped.headers.get('content-disposition'), new RegExp(`job-${job.number}\\.zip`));
    const bytes = Buffer.from(await zipped.arrayBuffer());
    assert.equal(bytes.readUInt32LE(0), 0x04034b50);
    assert.equal(bytes.toString('utf8', 30, 30 + bytes.readUInt16LE(26)), `${job.number}-1-photo-1.png`);
    assert.ok(bytes.subarray(30 + bytes.readUInt16LE(26), 30 + bytes.readUInt16LE(26) + png.length).equals(png));
    assert.equal((await fetch(base + '/api/job/' + '0'.repeat(48) + '/files.zip')).status, 404);
    // the jobs board carries the order's short number
    assert.equal((await (await fetch(base + '/api/admin/jobs', {headers: {Authorization: auth}})).json()).jobs[0].order.number, order.number);
  } finally { await new Promise(resolve => server.close(resolve)); fs.rmSync(dir, {recursive: true, force: true}); }
});
