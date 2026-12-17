// Zip: a reader for the parts of a workbook, and a writer. See ../xlsx.mts.

import * as zlib from 'node:zlib';

import { FormatError } from './xlsx-common.mts';
const SIG_EOCD = 0x06054b50;
const SIG_CENTRAL = 0x02014b50;
const SIG_LOCAL = 0x04034b50;
const U32_MAX = 0xffffffff;
const U16_MAX = 0xffff;

const CRC_TABLE = ((): Uint32Array => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(data: Uint8Array): number {
  if (typeof zlib.crc32 === 'function') return zlib.crc32(data);
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) c = CRC_TABLE[(c ^ data[i]!) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

interface ZipEntry {
  name: string;
  flags: number;
  method: number;
  crc: number;
  compressedSize: number;
  size: number;
  offset: number;
}

/** The end-of-central-directory record of a zip file, or null when the bytes are not a zip file. */
function findEndRecord(bytes: Buffer): number | null {
  const floor = Math.max(0, bytes.length - 22 - U16_MAX);
  for (let at = bytes.length - 22; at >= floor; at--) {
    if (bytes.readUInt32LE(at) === SIG_EOCD) return at;
  }
  return null;
}

/** A zip file held in memory: its directory is read up front, a part is inflated only when it is asked for. */
export class ZipArchive {
  readonly bytes: Buffer;
  readonly entries: ReadonlyMap<string, ZipEntry>;
  readonly unpackedBytes: number;
  private readonly shift: number;

  private readonly limit: number;
  private inflated = 0;

  private constructor(bytes: Buffer, entries: Map<string, ZipEntry>, unpackedBytes: number, shift: number, limit: number) {
    this.bytes = bytes;
    this.entries = entries;
    this.unpackedBytes = unpackedBytes;
    this.shift = shift;
    this.limit = limit;
  }

  static isZip(bytes: Buffer): boolean {
    return findEndRecord(bytes) !== null;
  }

  /** `limit` is the most all the parts together may inflate to over the life of the archive. */
  static open(bytes: Buffer, limit = Infinity): ZipArchive {
    const end = findEndRecord(bytes);
    if (end === null) throw new FormatError('File is not a zip file');
    const disk = bytes.readUInt16LE(end + 4);
    const directoryDisk = bytes.readUInt16LE(end + 6);
    const count = bytes.readUInt16LE(end + 10);
    const directorySize = bytes.readUInt32LE(end + 12);
    const directoryOffset = bytes.readUInt32LE(end + 16);
    if (count === U16_MAX || directorySize === U32_MAX || directoryOffset === U32_MAX) {
      throw new FormatError('zip64 archives are not supported');
    }
    if (disk !== 0 || directoryDisk !== 0) throw new FormatError('archives in several parts are not supported');
    const shift = end - directorySize - directoryOffset;
    if (shift < 0) throw new FormatError('bad offset for the central directory');
    const entries = new Map<string, ZipEntry>();
    let at = directoryOffset + shift;
    let unpacked = 0;
    for (let n = 0; n < count; n++) {
      if (at + 46 > bytes.length || bytes.readUInt32LE(at) !== SIG_CENTRAL) throw new FormatError('bad magic number for the central directory');
      const flags = bytes.readUInt16LE(at + 8);
      const nameLength = bytes.readUInt16LE(at + 28);
      const extraLength = bytes.readUInt16LE(at + 30);
      const commentLength = bytes.readUInt16LE(at + 32);
      const entry: ZipEntry = {
        name: '',
        flags,
        method: bytes.readUInt16LE(at + 10),
        crc: bytes.readUInt32LE(at + 16),
        compressedSize: bytes.readUInt32LE(at + 20),
        size: bytes.readUInt32LE(at + 24),
        offset: bytes.readUInt32LE(at + 42),
      };
      if (at + 46 + nameLength + extraLength + commentLength > bytes.length) throw new FormatError('truncated central directory');
      const rawName = bytes.subarray(at + 46, at + 46 + nameLength);
      entry.name = flags & 0x800 ? rawName.toString('utf8') : rawName.toString('latin1');
      if (entry.compressedSize === U32_MAX || entry.size === U32_MAX || entry.offset === U32_MAX) {
        throw new FormatError('zip64 archives are not supported');
      }
      entries.set(entry.name, entry);
      unpacked += entry.size;
      at += 46 + nameLength + extraLength + commentLength;
    }
    return new ZipArchive(bytes, entries, unpacked, shift, limit);
  }

  has(name: string): boolean {
    return this.entries.has(name);
  }

  /** The bytes of one part. Its declared size is the most it may inflate to, and it must inflate to exactly that. */
  read(name: string): Buffer {
    const entry = this.entries.get(name);
    if (!entry) throw new FormatError(`there is no part ${name} in the archive`);
    if (entry.flags & 1) throw new FormatError(`part ${name} is encrypted`);
    if (entry.method !== 0 && entry.method !== 8) throw new FormatError(`part ${name} uses compression method ${entry.method}, which is not supported`);
    const local = entry.offset + this.shift;
    if (local + 30 > this.bytes.length || this.bytes.readUInt32LE(local) !== SIG_LOCAL) throw new FormatError(`bad magic number for the file header of ${name}`);
    const nameLength = this.bytes.readUInt16LE(local + 26);
    const localName = this.bytes.subarray(local + 30, local + 30 + nameLength);
    if ((this.bytes.readUInt16LE(local + 6) & 0x800 ? localName.toString('utf8') : localName.toString('latin1')) !== entry.name) {
      throw new FormatError(`the name of part ${name} in its file header and in the directory differ`);
    }
    const start = local + 30 + nameLength + this.bytes.readUInt16LE(local + 28);
    const stop = start + entry.compressedSize;
    if (stop > this.bytes.length) throw new FormatError(`part ${name} is cut short`);
    if (this.inflated + entry.size > this.limit) throw new FormatError(`the parts of the archive together unpack to more than the ${this.limit} allowed`);
    this.inflated += entry.size;
    const packed = this.bytes.subarray(start, stop);
    let data: Buffer;
    if (entry.method === 0) {
      if (entry.compressedSize !== entry.size) throw new FormatError(`part ${name} is stored with two different sizes`);
      data = packed;
    } else {
      try {
        data = zlib.inflateRawSync(packed, { maxOutputLength: Math.max(1, entry.size) });
      } catch (error) {
        throw new FormatError(`part ${name} does not inflate to its declared ${entry.size} bytes (${(error as Error).message})`);
      }
    }
    if (data.length !== entry.size) throw new FormatError(`part ${name} is ${data.length} bytes, its header says ${entry.size}`);
    if (crc32(data) !== entry.crc) throw new FormatError(`bad CRC-32 for part ${name}`);
    return data;
  }
}

/** A zip file of the given parts, each deflated, with a fixed date so the same parts give the same bytes. */
export function buildZip(parts: readonly { name: string; data: Buffer }[]): Buffer {
  const chunks: Buffer[] = [];
  const directory: Buffer[] = [];
  let offset = 0;
  for (const { name, data } of parts) {
    const packed = zlib.deflateRawSync(data, { level: 9 });
    const nameBytes = Buffer.from(name, 'utf8');
    const crc = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(SIG_LOCAL, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x800, 6);
    local.writeUInt16LE(8, 8);
    local.writeUInt16LE(0, 10);
    local.writeUInt16LE(0x21, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(packed.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBytes.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(SIG_CENTRAL, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x800, 8);
    central.writeUInt16LE(8, 10);
    central.writeUInt16LE(0, 12);
    central.writeUInt16LE(0x21, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(packed.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(nameBytes.length, 28);
    central.writeUInt32LE(offset, 42);
    chunks.push(local, nameBytes, packed);
    directory.push(central, nameBytes);
    offset += local.length + nameBytes.length + packed.length;
  }
  const directoryBytes = Buffer.concat(directory);
  const endRecord = Buffer.alloc(22);
  endRecord.writeUInt32LE(SIG_EOCD, 0);
  endRecord.writeUInt16LE(parts.length, 8);
  endRecord.writeUInt16LE(parts.length, 10);
  endRecord.writeUInt32LE(directoryBytes.length, 12);
  endRecord.writeUInt32LE(offset, 16);
  return Buffer.concat([...chunks, directoryBytes, endRecord]);
}
