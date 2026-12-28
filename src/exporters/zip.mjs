import zlib from 'node:zlib';

const MAX_ZIP_ENTRIES = 65535;
const MAX_SINGLE_ENTRY_BYTES = 32 * 1024 * 1024;
const MAX_TOTAL_UNCOMPRESSED_BYTES = 128 * 1024 * 1024;
const WINDOWS_RESERVED_NAME = /^(?:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\.|$)/i;
const PRECOMPRESSED_IMAGE_EXT_RE = /\.(?:png|jpe?g)$/i;

function validateZipEntryName(rawName, { allowTrailingDirSlash = false } = {}) {
  if (typeof rawName !== 'string' || !rawName) {
    throw new Error(`Unsafe ZIP entry name: "${rawName}"`);
  }
  if (/[\x00-\x1f\x7f]/.test(rawName)) {
    throw new Error(`Unsafe ZIP entry name (control characters): "${rawName}"`);
  }
  if (rawName.includes('\\')) {
    throw new Error(`Unsafe ZIP entry name (backslash forbidden): "${rawName}"`);
  }
  if (rawName.startsWith('/')) {
    throw new Error(`Unsafe ZIP entry name (absolute path forbidden): "${rawName}"`);
  }
  if (/^[A-Za-z]:/.test(rawName) || rawName.includes(':')) {
    throw new Error(`Unsafe ZIP entry name (drive letter or colon forbidden): "${rawName}"`);
  }
  const segs = rawName.split('/');
  for (let i = 0; i < segs.length; i += 1) {
    const seg = segs[i];
    if (!seg) {
      if (allowTrailingDirSlash && i === segs.length - 1 && rawName.length > 1) {
        continue;
      }
      throw new Error(`Unsafe ZIP entry name (empty path segment): "${rawName}"`);
    }
    if (seg === '..') {
      throw new Error(`Unsafe ZIP entry name (path traversal): "${rawName}"`);
    }
    if (/[. ]$/.test(seg)) {
      throw new Error(`Unsafe ZIP entry name (trailing dot or space in "${seg}"): "${rawName}"`);
    }
    if (WINDOWS_RESERVED_NAME.test(seg)) {
      throw new Error(`Unsafe ZIP entry name (Windows reserved name "${seg}"): "${rawName}"`);
    }
  }
  return rawName;
}

/**
 * Zero-dependency OPC-compliant ZIP archive builder and reader using Node 22/24 built-in zlib.
 * Enforces entry count caps, safe relative entry names, bounds checks, zip-bomb ceilings, and CRC32 verification.
 */
function crc32Bytes(buf) {
  if (typeof zlib.crc32 === 'function') {
    return zlib.crc32(buf) >>> 0;
  }
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    crc ^= buf[i];
    for (let j = 0; j < 8; j += 1) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

export function buildZipBuffer(entries) {
  if (!Array.isArray(entries) || entries.length > MAX_ZIP_ENTRIES) {
    throw new Error(`Invalid ZIP entries: expected array with <= ${MAX_ZIP_ENTRIES} entries`);
  }
  const localChunks = [];
  const centralChunks = [];
  const seenNames = new Set();
  let offset = 0;

  const dosTime = 0x0000;
  const dosDate = ((2026 - 1980) << 9) | (1 << 5) | 1;

  for (const entry of entries) {
    const name = validateZipEntryName(entry?.name);
    if (seenNames.has(name)) {
      throw new Error(`Duplicate ZIP entry name: "${name}"`);
    }
    seenNames.add(name);

    const nameBuf = Buffer.from(name, 'utf8');
    const rawBuf = Buffer.isBuffer(entry.data)
      ? entry.data
      : Buffer.from(String(entry.data), 'utf8');
    if (rawBuf.length > MAX_SINGLE_ENTRY_BYTES) {
      throw new Error(`ZIP entry exceeds maximum allowed size (${MAX_SINGLE_ENTRY_BYTES} bytes)`);
    }
    const crc = crc32Bytes(rawBuf);
    const useStore = PRECOMPRESSED_IMAGE_EXT_RE.test(name);
    const method = useStore ? 0 : 8;
    const compressed = useStore ? rawBuf : zlib.deflateRawSync(rawBuf, { level: 6 });

    const lfh = Buffer.alloc(30);
    lfh.writeUInt32LE(0x04034b50, 0);
    lfh.writeUInt16LE(20, 4);
    lfh.writeUInt16LE(0x0800, 6);
    lfh.writeUInt16LE(method, 8);
    lfh.writeUInt16LE(dosTime, 10);
    lfh.writeUInt16LE(dosDate, 12);
    lfh.writeUInt32LE(crc, 14);
    lfh.writeUInt32LE(compressed.length, 18);
    lfh.writeUInt32LE(rawBuf.length, 22);
    lfh.writeUInt16LE(nameBuf.length, 26);
    lfh.writeUInt16LE(0, 28);

    localChunks.push(lfh, nameBuf, compressed);

    const cdh = Buffer.alloc(46);
    cdh.writeUInt32LE(0x02014b50, 0);
    cdh.writeUInt16LE(20, 4);
    cdh.writeUInt16LE(20, 6);
    cdh.writeUInt16LE(0x0800, 8);
    cdh.writeUInt16LE(method, 10);
    cdh.writeUInt16LE(dosTime, 12);
    cdh.writeUInt16LE(dosDate, 14);
    cdh.writeUInt32LE(crc, 16);
    cdh.writeUInt32LE(compressed.length, 20);
    cdh.writeUInt32LE(rawBuf.length, 24);
    cdh.writeUInt16LE(nameBuf.length, 28);
    cdh.writeUInt16LE(0, 30);
    cdh.writeUInt16LE(0, 32);
    cdh.writeUInt16LE(0, 34);
    cdh.writeUInt16LE(0, 36);
    cdh.writeUInt32LE(0, 38);
    cdh.writeUInt32LE(offset, 42);

    centralChunks.push(cdh, nameBuf);
    offset += lfh.length + nameBuf.length + compressed.length;
  }

  const centralDir = Buffer.concat(centralChunks);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralDir.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localChunks, centralDir, eocd]);
}

/**
 * Safe zero-dependency ZIP entry reader with bounds checking, zip-bomb protection,
 * duplicate rejection, and CRC32 verification.
 */
export function readZipEntries(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 22) {
    throw new Error('Invalid ZIP archive: buffer too small');
  }
  const result = new Map();
  let eocdPos = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i -= 1) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocdPos = i;
      break;
    }
  }
  if (eocdPos === -1) throw new Error('Invalid ZIP archive: EOCD not found');

  const expectedEntries = buf.readUInt16LE(eocdPos + 10);
  const cdSize = buf.readUInt32LE(eocdPos + 12);
  const cdOffset = buf.readUInt32LE(eocdPos + 16);

  if (cdOffset > eocdPos || cdOffset + cdSize > eocdPos) {
    throw new Error('Invalid ZIP archive: central directory exceeds archive bounds');
  }

  let pos = cdOffset;
  const cdEnd = cdOffset + cdSize;
  let totalUncompressed = 0;

  while (pos < cdEnd) {
    if (pos + 46 > cdEnd) {
      throw new Error('Invalid ZIP archive: truncated central directory entry');
    }
    if (buf.readUInt32LE(pos) !== 0x02014b50) {
      throw new Error('Invalid ZIP archive: bad central directory header signature');
    }
    const method = buf.readUInt16LE(pos + 10);
    const expectedCrc = buf.readUInt32LE(pos + 16);
    const compSize = buf.readUInt32LE(pos + 20);
    const uncompSize = buf.readUInt32LE(pos + 24);
    const nameLen = buf.readUInt16LE(pos + 28);
    const extraLen = buf.readUInt16LE(pos + 30);
    const commentLen = buf.readUInt16LE(pos + 32);
    const localOffset = buf.readUInt32LE(pos + 42);

    if (pos + 46 + nameLen + extraLen + commentLen > cdEnd) {
      throw new Error('Invalid ZIP archive: central directory variable fields out of bounds');
    }
    if (uncompSize > MAX_SINGLE_ENTRY_BYTES) {
      throw new Error(`ZIP entry exceeds maximum allowed size (${MAX_SINGLE_ENTRY_BYTES} bytes)`);
    }

    const rawName = buf.subarray(pos + 46, pos + 46 + nameLen).toString('utf8');
    const name = validateZipEntryName(rawName, { allowTrailingDirSlash: true });
    if (result.has(name)) {
      throw new Error(`Invalid ZIP archive: duplicate entry "${name}"`);
    }

    if (localOffset + 30 > buf.length || buf.readUInt32LE(localOffset) !== 0x04034b50) {
      throw new Error(`Invalid ZIP archive: bad local file header for "${name}"`);
    }
    const localNameLen = buf.readUInt16LE(localOffset + 26);
    const localExtraLen = buf.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + localNameLen + localExtraLen;
    if (dataStart + compSize > buf.length) {
      throw new Error(`Invalid ZIP archive: compressed data out of bounds for "${name}"`);
    }
    const compData = buf.subarray(dataStart, dataStart + compSize);

    let raw;
    if (method === 0) {
      if (compSize !== uncompSize) {
        throw new Error(`Invalid ZIP archive: stored size mismatch for "${name}"`);
      }
      if (compData.length > MAX_SINGLE_ENTRY_BYTES) {
        throw new Error(`ZIP entry exceeds maximum allowed size (${MAX_SINGLE_ENTRY_BYTES} bytes)`);
      }
      raw = Buffer.from(compData);
    } else if (method === 8) {
      raw = zlib.inflateRawSync(compData, { maxOutputLength: MAX_SINGLE_ENTRY_BYTES });
    } else {
      throw new Error(`Unsupported ZIP compression method ${method} for "${name}"`);
    }

    totalUncompressed += raw.length;
    if (totalUncompressed > MAX_TOTAL_UNCOMPRESSED_BYTES) {
      throw new Error(`ZIP archive exceeds total uncompressed budget (${MAX_TOTAL_UNCOMPRESSED_BYTES} bytes)`);
    }
    const actualCrc = crc32Bytes(raw);
    if (actualCrc !== expectedCrc) {
      throw new Error(`ZIP CRC32 mismatch for "${name}"`);
    }

    result.set(name, raw);
    pos += 46 + nameLen + extraLen + commentLen;
  }

  if (result.size !== expectedEntries) {
    throw new Error(`Invalid ZIP archive: EOCD declares ${expectedEntries} entries but central directory yielded ${result.size}`);
  }

  return result;
}
