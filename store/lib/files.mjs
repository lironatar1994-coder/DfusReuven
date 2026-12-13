/* Files for the supplier's job page, without packages: one ZIP with every file of a job ("הורדת כל הקבצים"), and
   the pixel size of an image read from its header (so the supplier sees if a print file is big enough). */

const CRC_TABLE = Array.from({length: 256}, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
export function crc32(bytes) {
  let c = 0xffffffff;
  for (const b of bytes) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

// entries: [{name, data: Buffer}] → a ZIP file. The files are stored as they are (photos are compressed already);
// names are UTF-8 (flag bit 11), times are the shop's local time.
export function zip(entries, at = new Date()) {
  const parts = [], central = [];
  const local = new Date(at.toLocaleString('en-US', {timeZone: 'Asia/Jerusalem'}));
  const time = (local.getHours() << 11) | (local.getMinutes() << 5) | Math.floor(local.getSeconds() / 2);
  const day = ((local.getFullYear() - 1980) << 9) | ((local.getMonth() + 1) << 5) | local.getDate();
  let offset = 0;
  for (const {name, data} of entries) {
    const file = Buffer.from(name, 'utf8'), crc = crc32(data);
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0); head.writeUInt16LE(20, 4); head.writeUInt16LE(0x0800, 6); head.writeUInt16LE(0, 8);
    head.writeUInt16LE(time, 10); head.writeUInt16LE(day, 12); head.writeUInt32LE(crc, 14);
    head.writeUInt32LE(data.length, 18); head.writeUInt32LE(data.length, 22); head.writeUInt16LE(file.length, 26); head.writeUInt16LE(0, 28);
    parts.push(head, file, data);
    const dir = Buffer.alloc(46);
    dir.writeUInt32LE(0x02014b50, 0); dir.writeUInt16LE(20, 4); dir.writeUInt16LE(20, 6); dir.writeUInt16LE(0x0800, 8); dir.writeUInt16LE(0, 10);
    dir.writeUInt16LE(time, 12); dir.writeUInt16LE(day, 14); dir.writeUInt32LE(crc, 16); dir.writeUInt32LE(data.length, 20); dir.writeUInt32LE(data.length, 24);
    dir.writeUInt16LE(file.length, 28); dir.writeUInt32LE(offset, 42);
    central.push(dir, file);
    offset += head.length + file.length + data.length;
  }
  const size = central.reduce((sum, b) => sum + b.length, 0), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(size, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, ...central, end]);
}

// {w, h} in pixels for a PNG, JPEG or WebP, or null
export function imageSize(bytes) {
  if (!bytes || bytes.length < 24) return null;
  if (bytes.readUInt32BE(0) === 0x89504e47) return {w: bytes.readUInt32BE(16), h: bytes.readUInt32BE(20)};
  if (bytes[0] === 0xff && bytes[1] === 0xd8) {
    for (let i = 2; i + 9 < bytes.length;) {
      if (bytes[i] !== 0xff) { i++; continue; }
      const marker = bytes[i + 1];
      if (marker === 0xff) { i++; continue; }
      if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) { i += 2; continue; }
      // a start-of-frame segment (not DHT, JPG or DAC) carries the height and the width
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return {w: bytes.readUInt16BE(i + 7), h: bytes.readUInt16BE(i + 5)};
      i += 2 + bytes.readUInt16BE(i + 2);
    }
    return null;
  }
  if (bytes.length >= 30 && bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP') {
    const kind = bytes.toString('ascii', 12, 16);
    if (kind === 'VP8X') return {w: 1 + bytes.readUIntLE(24, 3), h: 1 + bytes.readUIntLE(27, 3)};
    if (kind === 'VP8L') { const b = bytes.readUInt32LE(21); return {w: 1 + (b & 0x3fff), h: 1 + ((b >>> 14) & 0x3fff)}; }
    if (kind === 'VP8 ') return {w: bytes.readUInt16LE(26) & 0x3fff, h: bytes.readUInt16LE(28) & 0x3fff};
  }
  return null;
}
