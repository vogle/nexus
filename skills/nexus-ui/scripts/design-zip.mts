// A zip reader for the ui pack's sketch import (sketch-import.mts), for a file the user exported from another tool,
// which is not to be trusted.
//
// The reader is copied from the arch pack's workbook reader (packs do not import each other's code) without the
// writer, and with the limits that matter here: the number of entries, the total size the directory declares, and the
// names of the entries. A part is inflated only when it is asked for; its declared size is the most it may inflate to,
// it must inflate to exactly that, and its CRC-32 must match. Needs only Node.

import * as zlib from 'node:zlib';

export class ZipError extends Error {}

const SIG_EOCD = 0x06054b50;
const SIG_CENTRAL = 0x02014b50;
const SIG_LOCAL = 0x04034b50;
const U32_MAX = 0xffffffff;
const U16_MAX = 0xffff;

const CRC_TABLE = ((): Uint32Array => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(data: Uint8Array): number {
  if (typeof zlib.crc32 === 'function') return zlib.crc32(data);
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i += 1) c = CRC_TABLE[(c ^ data[i]!) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

export type ZipEntry = { name: string; flags: number; method: number; crc: number; compressedSize: number; size: number; offset: number };
export type ZipLimits = { maxEntries: number; maxUnpacked: number };

/** The end-of-central-directory record of a zip file, or null when the bytes are not a zip file. */
function findEndRecord(bytes: Buffer): number | null {
  const floor = Math.max(0, bytes.length - 22 - U16_MAX);
  for (let at = bytes.length - 22; at >= floor; at -= 1) {
    if (bytes.readUInt32LE(at) === SIG_EOCD) return at;
  }
  return null;
}

/** Why an entry name may not be unpacked, or null: it must stay inside the folder it is unpacked into. */
export function entryProblem(name: string): string | null {
  if (name === '' || /[\u0000-\u001f\u007f]/.test(name)) return 'has an empty name or a control character in it';
  if (name.startsWith('/') || name.includes('\\') || /^[A-Za-z]:/.test(name)) return 'is an absolute path or uses a backslash';
  if (name.split('/').some((segment) => segment === '..')) return 'has a .. segment';
  if (/%(?:2e|2f|5c)/i.test(name)) return 'has an encoded dot or slash in it';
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

  static open(bytes: Buffer, limits: ZipLimits): ZipArchive {
    const end = findEndRecord(bytes);
    if (end === null) throw new ZipError('the file is not a zip file');
    const disk = bytes.readUInt16LE(end + 4);
    const directoryDisk = bytes.readUInt16LE(end + 6);
    const count = bytes.readUInt16LE(end + 10);
    const directorySize = bytes.readUInt32LE(end + 12);
    const directoryOffset = bytes.readUInt32LE(end + 16);
    if (count === U16_MAX || directorySize === U32_MAX || directoryOffset === U32_MAX) throw new ZipError('zip64 archives are not supported');
    if (disk !== 0 || directoryDisk !== 0) throw new ZipError('archives in several parts are not supported');
    if (count > limits.maxEntries) throw new ZipError(`the zip holds ${count} entries, more than the ${limits.maxEntries} allowed`);
    const shift = end - directorySize - directoryOffset;
    if (shift < 0) throw new ZipError('bad offset for the central directory');
    const entries = new Map<string, ZipEntry>();
    let at = directoryOffset + shift;
    let unpacked = 0;
    for (let n = 0; n < count; n += 1) {
      if (at + 46 > bytes.length || bytes.readUInt32LE(at) !== SIG_CENTRAL) throw new ZipError('bad magic number for the central directory');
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
      if (at + 46 + nameLength + extraLength + commentLength > bytes.length) throw new ZipError('truncated central directory');
      const rawName = bytes.subarray(at + 46, at + 46 + nameLength);
      entry.name = flags & 0x800 ? rawName.toString('utf8') : rawName.toString('latin1');
      if (entry.compressedSize === U32_MAX || entry.size === U32_MAX || entry.offset === U32_MAX) throw new ZipError('zip64 archives are not supported');
      if (entries.has(entry.name)) throw new ZipError('two entries of the zip have the same name');
      entries.set(entry.name, entry);
      unpacked += entry.size;
      if (unpacked > limits.maxUnpacked) throw new ZipError(`the zip would unpack to more than the ${limits.maxUnpacked} bytes allowed`);
      at += 46 + nameLength + extraLength + commentLength;
    }
    return new ZipArchive(bytes, entries, unpacked, shift, limits.maxUnpacked);
  }

  /** The bytes of one part. Its declared size is the most it may inflate to, and it must inflate to exactly that. */
  read(name: string): Buffer {
    const entry = this.entries.get(name);
    if (!entry) throw new ZipError('there is no such part in the zip');
    if (entry.flags & 1) throw new ZipError('the part is encrypted');
    if (entry.method !== 0 && entry.method !== 8) throw new ZipError(`the part uses compression method ${entry.method}, which is not supported`);
    const local = entry.offset + this.shift;
    if (local + 30 > this.bytes.length || this.bytes.readUInt32LE(local) !== SIG_LOCAL) throw new ZipError('bad magic number for the file header of the part');
    const nameLength = this.bytes.readUInt16LE(local + 26);
    const localName = this.bytes.subarray(local + 30, local + 30 + nameLength);
    if ((this.bytes.readUInt16LE(local + 6) & 0x800 ? localName.toString('utf8') : localName.toString('latin1')) !== entry.name) {
      throw new ZipError('the name of the part in its file header and in the directory differ');
    }
    const start = local + 30 + nameLength + this.bytes.readUInt16LE(local + 28);
    const stop = start + entry.compressedSize;
    if (stop > this.bytes.length) throw new ZipError('the part is cut short');
    if (this.inflated + entry.size > this.limit) throw new ZipError(`the parts of the zip together unpack to more than the ${this.limit} bytes allowed`);
    this.inflated += entry.size;
    const packed = this.bytes.subarray(start, stop);
    let data: Buffer;
    if (entry.method === 0) {
      if (entry.compressedSize !== entry.size) throw new ZipError('the part is stored with two different sizes');
      data = packed;
    } else {
      try {
        data = zlib.inflateRawSync(packed, { maxOutputLength: Math.max(1, entry.size) });
      } catch (error) {
        throw new ZipError(`the part does not inflate to its declared ${entry.size} bytes (${(error as Error).message})`);
      }
    }
    if (data.length !== entry.size) throw new ZipError(`the part is ${data.length} bytes, its header says ${entry.size}`);
    if (crc32(data) !== entry.crc) throw new ZipError('bad CRC-32 for the part');
    return data;
  }
}
