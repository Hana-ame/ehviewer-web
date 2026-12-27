/* Minimal ZIP writer (STORE method, no compression).
 *
 * Downloaded gallery images are already compressed (webp/jpg/png), so the ZIP
 * "store" method is all we need and it keeps the writer tiny and dependency-free.
 * File names are written as UTF-8 (general purpose bit 11).
 */

const encoder = new TextEncoder();

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

export function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

export function toUint8Array(data) {
  if (data instanceof Uint8Array) return data;
  if (data instanceof ArrayBuffer) return new Uint8Array(data);
  if (ArrayBuffer.isView(data)) return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  throw new TypeError('Unsupported ZIP entry data');
}

function dosDateTime(d) {
  const year = Math.max(1980, d.getFullYear());
  const date = ((year - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
  const time = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
  return { time, date };
}

/**
 * Build a ZIP archive from `[{ name, data }]` where data is Uint8Array /
 * ArrayBuffer / typed array view. Returns a Blob (type application/zip).
 */
export function buildZip(entries, { date = new Date() } = {}) {
  const files = (entries || []).map((entry) => {
    const nameBytes = encoder.encode(String(entry.name || '').replace(/^\/+/, ''));
    const data = toUint8Array(entry.data);
    return { nameBytes, data, crc: crc32(data), offset: 0 };
  });
  if (files.length > 0xffff) throw new Error('ZIP 条目数量超出上限 (65535)');

  let localSize = 0;
  let centralSize = 0;
  for (const f of files) {
    localSize += 30 + f.nameBytes.length + f.data.length;
    centralSize += 46 + f.nameBytes.length;
  }
  const total = localSize + centralSize + 22;
  if (total > 0xffffffff) throw new Error('ZIP 体积过大，无法导出');

  const out = new Uint8Array(total);
  const view = new DataView(out.buffer);
  const { time, date: dosDate } = dosDateTime(date);
  let pos = 0;

  for (const f of files) {
    f.offset = pos;
    view.setUint32(pos, 0x04034b50, true); // local file header signature
    view.setUint16(pos + 4, 20, true); // version needed to extract
    view.setUint16(pos + 6, 0x0800, true); // general purpose flags: UTF-8 file name
    view.setUint16(pos + 8, 0, true); // compression method: store
    view.setUint16(pos + 10, time, true);
    view.setUint16(pos + 12, dosDate, true);
    view.setUint32(pos + 14, f.crc, true);
    view.setUint32(pos + 18, f.data.length, true); // compressed size
    view.setUint32(pos + 22, f.data.length, true); // uncompressed size
    view.setUint16(pos + 26, f.nameBytes.length, true);
    view.setUint16(pos + 28, 0, true); // extra field length
    out.set(f.nameBytes, pos + 30);
    out.set(f.data, pos + 30 + f.nameBytes.length);
    pos += 30 + f.nameBytes.length + f.data.length;
  }

  const centralStart = pos;
  for (const f of files) {
    view.setUint32(pos, 0x02014b50, true); // central directory header signature
    view.setUint16(pos + 4, 20, true); // version made by
    view.setUint16(pos + 6, 20, true); // version needed to extract
    view.setUint16(pos + 8, 0x0800, true); // UTF-8 file name flag
    view.setUint16(pos + 10, 0, true); // compression method: store
    view.setUint16(pos + 12, time, true);
    view.setUint16(pos + 14, dosDate, true);
    view.setUint32(pos + 16, f.crc, true);
    view.setUint32(pos + 20, f.data.length, true);
    view.setUint32(pos + 24, f.data.length, true);
    view.setUint16(pos + 28, f.nameBytes.length, true);
    view.setUint16(pos + 30, 0, true); // extra field length
    view.setUint16(pos + 32, 0, true); // file comment length
    view.setUint16(pos + 34, 0, true); // disk number start
    view.setUint16(pos + 36, 0, true); // internal file attributes
    view.setUint32(pos + 38, 0, true); // external file attributes
    view.setUint32(pos + 42, f.offset, true); // relative offset of local header
    out.set(f.nameBytes, pos + 46);
    pos += 46 + f.nameBytes.length;
  }

  view.setUint32(pos, 0x06054b50, true); // end of central directory signature
  view.setUint16(pos + 4, 0, true); // number of this disk
  view.setUint16(pos + 6, 0, true); // disk where central directory starts
  view.setUint16(pos + 8, files.length, true); // entries on this disk
  view.setUint16(pos + 10, files.length, true); // total entries
  view.setUint32(pos + 12, pos - centralStart, true); // size of central directory
  view.setUint32(pos + 16, centralStart, true); // offset of central directory
  view.setUint16(pos + 20, 0, true); // comment length

  return new Blob([out], { type: 'application/zip' });
}