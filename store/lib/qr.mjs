/* A QR code for the printed job ticket: scanning it opens the order in the admin.
   Byte mode, versions 1-10 (up to 213 bytes at level M), written from the QR standard (ISO/IEC 18004) so the site
   needs no package. tests/admin-ui.test.mjs checks it against the standard's worked examples and reads every
   symbol back (format bits, Reed-Solomon check of each block, the text). */

const LEVELS = {L: 1, M: 0, Q: 3, H: 2}; // the two format bits of each error-correction level
// per version 1-10: error-correction codewords in each block, and how many blocks
const ECC_PER_BLOCK = {L: [7, 10, 15, 20, 26, 18, 20, 24, 30, 18], M: [10, 16, 26, 18, 24, 16, 18, 22, 22, 26], Q: [13, 22, 18, 26, 18, 24, 18, 22, 20, 24], H: [17, 28, 22, 16, 22, 28, 26, 26, 24, 28]};
const BLOCKS = {L: [1, 1, 1, 1, 1, 2, 2, 2, 2, 4], M: [1, 1, 1, 2, 2, 4, 4, 4, 5, 5], Q: [1, 1, 2, 2, 4, 4, 6, 6, 8, 8], H: [1, 1, 2, 4, 4, 4, 5, 6, 8, 8]};
export const MAX_VERSION = 10;

// modules left for data and error correction once the fixed patterns are drawn
export function rawModules(version) {
  let n = (16 * version + 128) * version + 64;
  if (version >= 2) { const align = Math.floor(version / 7) + 2; n -= (25 * align - 10) * align - 55; if (version >= 7) n -= 36; }
  return n;
}
export const dataCodewords = (version, level) => Math.floor(rawModules(version) / 8) - ECC_PER_BLOCK[level][version - 1] * BLOCKS[level][version - 1];
export const blockLayout = (version, level) => ({blocks: BLOCKS[level][version - 1], ecc: ECC_PER_BLOCK[level][version - 1], total: Math.floor(rawModules(version) / 8)});

/* ---------- Reed-Solomon over GF(256), polynomial x^8 + x^4 + x^3 + x^2 + 1 ---------- */
export function gfMul(x, y) {
  let z = 0;
  for (let i = 7; i >= 0; i--) { z = (z << 1) ^ ((z >>> 7) * 0x11d); z ^= ((y >>> i) & 1) * x; }
  return z;
}
// the generator polynomial with roots 1, α, α², … (highest power first, leading 1 left out)
export function rsDivisor(degree) {
  const out = new Array(degree).fill(0);
  out[degree - 1] = 1;
  let root = 1;
  for (let i = 0; i < degree; i++) {
    for (let j = 0; j < degree; j++) { out[j] = gfMul(out[j], root); if (j + 1 < degree) out[j] ^= out[j + 1]; }
    root = gfMul(root, 2);
  }
  return out;
}
export function rsRemainder(data, divisor) {
  const out = divisor.map(() => 0);
  for (const b of data) {
    const factor = b ^ out.shift();
    out.push(0);
    divisor.forEach((c, i) => { out[i] ^= gfMul(c, factor); });
  }
  return out;
}

/* ---------- format and version information (BCH codes) ---------- */
export function formatBits(level, mask) {
  const data = LEVELS[level] << 3 | mask;
  let rem = data;
  for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
  return (data << 10 | rem) ^ 0x5412;
}
export function versionBits(version) {
  let rem = version;
  for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
  return version << 12 | rem;
}
export function alignmentPositions(version) {
  if (version === 1) return [];
  const count = Math.floor(version / 7) + 2, size = version * 4 + 17;
  const step = Math.ceil((version * 4 + 4) / (count * 2 - 2)) * 2, out = [6];
  for (let pos = size - 7; out.length < count; pos -= step) out.splice(1, 0, pos);
  return out;
}
const MASKS = [
  (x, y) => (x + y) % 2 === 0, (x, y) => y % 2 === 0, x => x % 3 === 0, (x, y) => (x + y) % 3 === 0,
  (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0, (x, y) => x * y % 2 + x * y % 3 === 0,
  (x, y) => (x * y % 2 + x * y % 3) % 2 === 0, (x, y) => ((x + y) % 2 + x * y % 3) % 2 === 0,
];
export const maskAt = (mask, x, y) => MASKS[mask](x, y);

/* ---------- the data: mode, length, bytes, padding, then error correction interleaved by block ---------- */
export function encodeData(bytes, version, level) {
  const capacity = dataCodewords(version, level) * 8, bits = [];
  const put = (value, length) => { for (let i = length - 1; i >= 0; i--) bits.push((value >>> i) & 1); };
  put(0b0100, 4); put(bytes.length, version < 10 ? 8 : 16);
  for (const b of bytes) put(b, 8);
  if (bits.length > capacity) throw new RangeError('too long for this version');
  put(0, Math.min(4, capacity - bits.length));
  put(0, (8 - bits.length % 8) % 8);
  for (let pad = 0xec; bits.length < capacity; pad ^= 0xec ^ 0x11) put(pad, 8);
  const out = [];
  for (let i = 0; i < bits.length; i += 8) out.push(bits.slice(i, i + 8).reduce((v, b) => v << 1 | b, 0));
  return out;
}
export function interleave(data, version, level) {
  const {blocks: count, ecc, total} = blockLayout(version, level);
  const short = count - total % count, shortLen = Math.floor(total / count), divisor = rsDivisor(ecc), blocks = [];
  for (let i = 0, k = 0; i < count; i++) {
    const part = data.slice(k, k + shortLen - ecc + (i < short ? 0 : 1));
    k += part.length;
    const check = rsRemainder(part, divisor);
    if (i < short) part.push(0);
    blocks.push([...part, ...check]);
  }
  const out = [];
  for (let i = 0; i < blocks[0].length; i++) blocks.forEach((b, j) => { if (i !== shortLen - ecc || j >= short) out.push(b[i]); });
  return out;
}

/* ---------- the symbol ---------- */
function penalty(m) {
  const size = m.length;
  let score = 0, dark = 0;
  const lines = [...m, ...m.map((_, x) => m.map(row => row[x]))];
  const finder = [[1, 0, 1, 1, 1, 0, 1, 0, 0, 0, 0], [0, 0, 0, 0, 1, 0, 1, 1, 1, 0, 1]];
  for (const line of lines) {
    let run = 1;
    for (let i = 1; i <= size; i++) {
      if (i < size && line[i] === line[i - 1]) run++;
      else { if (run >= 5) score += run - 2; run = 1; }
    }
    // a pattern that looks like a finder, with light modules (or the quiet zone) on one side
    const padded = [0, 0, 0, 0, ...line.map(Number), 0, 0, 0, 0];
    for (let i = 0; i + 11 <= padded.length; i++) if (finder.some(p => p.every((v, k) => padded[i + k] === v))) score += 40;
  }
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    if (m[y][x]) dark++;
    if (x < size - 1 && y < size - 1 && m[y][x] === m[y][x + 1] && m[y][x] === m[y + 1][x] && m[y][x] === m[y + 1][x + 1]) score += 3;
  }
  return score + (Math.ceil(Math.abs(dark * 20 - size * size * 10) / (size * size)) - 1) * 10;
}

// {version, level, mask, size, modules: rows of booleans (true = dark)}; mask is chosen by the standard's penalty rules
export function qrMatrix(text, {level = 'M', mask: forcedMask = null} = {}) {
  const bytes = [...new TextEncoder().encode(String(text))];
  let version = 1;
  while (version <= MAX_VERSION && 4 + (version < 10 ? 8 : 16) + bytes.length * 8 > dataCodewords(version, level) * 8) version++;
  if (version > MAX_VERSION) throw new RangeError('the text is too long for a QR code here');
  const size = version * 4 + 17;
  const modules = Array.from({length: size}, () => new Array(size).fill(false));
  const fixed = Array.from({length: size}, () => new Array(size).fill(false));
  const set = (x, y, dark) => { modules[y][x] = dark; fixed[y][x] = true; };
  // timing, finders with their separators, alignment patterns
  for (let i = 0; i < size; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
  for (const [cx, cy] of [[3, 3], [size - 4, 3], [3, size - 4]]) for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
    const x = cx + dx, y = cy + dy, d = Math.max(Math.abs(dx), Math.abs(dy));
    if (x >= 0 && x < size && y >= 0 && y < size) set(x, y, d !== 2 && d !== 4);
  }
  const align = alignmentPositions(version), last = align.length - 1;
  align.forEach((ax, i) => align.forEach((ay, j) => {
    if ((i === 0 && j === 0) || (i === 0 && j === last) || (i === last && j === 0)) return;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) set(ax + dx, ay + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
  }));
  const drawFormat = mask => {
    const bits = formatBits(level, mask), bit = i => (bits >>> i & 1) === 1;
    for (let i = 0; i <= 5; i++) set(8, i, bit(i));
    set(8, 7, bit(6)); set(8, 8, bit(7)); set(7, 8, bit(8));
    for (let i = 9; i < 15; i++) set(14 - i, 8, bit(i));
    for (let i = 0; i < 8; i++) set(size - 1 - i, 8, bit(i));
    for (let i = 8; i < 15; i++) set(8, size - 15 + i, bit(i));
    set(8, size - 8, true); // the dark module
  };
  drawFormat(0);
  if (version >= 7) {
    const bits = versionBits(version);
    for (let i = 0; i < 18; i++) { const dark = (bits >>> i & 1) === 1, a = size - 11 + i % 3, b = Math.floor(i / 3); set(a, b, dark); set(b, a, dark); }
  }
  // the codewords, in two-module columns from the bottom right, up and down in turn, skipping the timing column
  const codewords = interleave(encodeData(bytes, version, level), version, level);
  let i = 0;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let v = 0; v < size; v++) for (let j = 0; j < 2; j++) {
      const x = right - j, y = ((right + 1) & 2) === 0 ? size - 1 - v : v;
      if (!fixed[y][x] && i < codewords.length * 8) { modules[y][x] = (codewords[i >>> 3] >>> (7 - (i & 7)) & 1) === 1; i++; }
    }
  }
  const apply = mask => { for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (!fixed[y][x] && MASKS[mask](x, y)) modules[y][x] = !modules[y][x]; };
  let mask = forcedMask;
  if (mask === null) {
    let best = Infinity;
    for (let m = 0; m < 8; m++) { apply(m); drawFormat(m); const p = penalty(modules); if (p < best) { best = p; mask = m; } apply(m); }
  }
  apply(mask); drawFormat(mask);
  return {version, level, mask, size, modules};
}

// An SVG (black on white, with the four-module quiet zone); each run of dark modules in a row is one rectangle.
export function qrSvg(text, options = {}) {
  const {size, modules} = qrMatrix(text, options), q = 4, full = size + q * 2;
  let path = '';
  modules.forEach((row, y) => {
    for (let x = 0; x < size; x++) {
      if (!row[x]) continue;
      let w = 1;
      while (x + w < size && row[x + w]) w++;
      path += `M${x + q} ${y + q}h${w}v1h-${w}z`;
      x += w - 1;
    }
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${full} ${full}" shape-rendering="crispEdges"><rect width="${full}" height="${full}" fill="#fff"/><path d="${path}" fill="#000"/></svg>`;
}
