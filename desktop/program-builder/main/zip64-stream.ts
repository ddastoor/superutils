// Zero-dependency streaming ZIP64 STORE writer built on Node 22 native zlib.crc32().
// Designed for multi-gigabyte (3-8+ GB) portable concert bundles:
// - Constant <2 MB RAM footprint regardless of archive size (streams 512 KB chunks directly to disk).
// - Full ZIP64 support (>4 GiB archive offsets, >4 GiB individual files, >65,535 entries).
// - Single-pass streaming read per file + exact 4-byte CRC-32 patch into Local File Header (no Data Descriptor quirks).
// - Preserves Unix executable permissions (e.g. 0o755 on Linux .AppImage and Launch_Linux.sh).
import { createReadStream, existsSync, mkdirSync, renameSync, rmSync, statSync } from 'node:fs';
import { open as fsOpen } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { crc32 } from 'node:zlib';

export interface Zip64Entry {
  /** Forward-slash relative path inside the archive (e.g. "concert/01_Intro.mp4"). */
  zipPath: string;
  /** Either an on-disk file path to stream OR an in-memory Buffer/Uint8Array. */
  absPath?: string;
  bytes?: Uint8Array;
  /** Optional POSIX file mode (default: 0o644; use 0o755 for Linux executables/scripts). */
  unixMode?: number;
  /** Optional modification date (default: file mtime or now). */
  mtime?: Date;
}

export interface Zip64StreamOpts {
  destZipPath: string;
  entries: Zip64Entry[];
  onProgress?: (info: {
    entryIndex: number;
    entryCount: number;
    entryName: string;
    bytesWritten: number;
    totalBytes: number;
  }) => void;
  signal?: AbortSignal;
  /** Internal test hook: lower threshold (default 0xFFFFFFFF) to force ZIP64 records in fast unit tests. */
  _zip64Threshold?: number;
}

export interface Zip64StreamResult {
  zipPath: string;
  entryCount: number;
  totalBytes: number;
  usedZip64: boolean;
}

const DEFAULT_ZIP64_THRESHOLD = 0xffffffff;
const CHUNK_SIZE = 512 * 1024;

function toDosTimeDate(d: Date): { dosTime: number; dosDate: number } {
  const year = Math.max(1980, Math.min(2107, d.getFullYear()));
  const month = d.getMonth() + 1;
  const day = d.getDate();
  const hours = d.getHours();
  const minutes = d.getMinutes();
  const seconds = Math.floor(d.getSeconds() / 2);
  const dosTime = ((hours & 0x1f) << 11) | ((minutes & 0x3f) << 5) | (seconds & 0x1f);
  const dosDate = (((year - 1980) & 0x7f) << 9) | ((month & 0x0f) << 5) | (day & 0x1f);
  return { dosTime, dosDate };
}

function normalizeZipPath(raw: string): string {
  return String(raw || '')
    .replace(/\\/g, '/')
    .replace(/^\/+/, '')
    .replace(/\/{2,}/g, '/');
}

interface WrittenCentralRecord {
  nameBuf: Buffer;
  dosTime: number;
  dosDate: number;
  crc: number;
  size: bigint;
  localOffset: bigint;
  unixMode: number;
  needZip64Size: boolean;
  needZip64Offset: boolean;
}

export async function writeZip64StoreStream(opts: Zip64StreamOpts): Promise<Zip64StreamResult> {
  const threshold = BigInt(
    typeof opts._zip64Threshold === 'number' && opts._zip64Threshold > 0
      ? Math.floor(opts._zip64Threshold)
      : DEFAULT_ZIP64_THRESHOLD,
  );
  const absDest = resolve(opts.destZipPath);
  mkdirSync(dirname(absDest), { recursive: true });

  // Pre-compute sizes for deterministic headers & accurate progress bars
  const prepared = opts.entries.map((entry) => {
    const cleanPath = normalizeZipPath(entry.zipPath);
    if (!cleanPath) throw new Error('ZIP64 entry path cannot be empty.');
    let size = 0;
    let mtime = entry.mtime || new Date();
    if (entry.bytes) {
      size = entry.bytes.byteLength;
    } else if (entry.absPath) {
      const st = statSync(entry.absPath);
      size = st.size;
      mtime = entry.mtime || st.mtime;
    } else {
      throw new Error(`ZIP64 entry "${cleanPath}" must specify absPath or bytes.`);
    }
    const unixMode = (entry.unixMode ?? 0o644) & 0o777;
    return { ...entry, zipPath: cleanPath, size, mtime, unixMode };
  });

  const totalPayloadBytes = prepared.reduce((acc, e) => acc + e.size, 0);
  const tmpZip = `${absDest}.tmp_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const fh = await fsOpen(tmpZip, 'w');

  let offset = 0n;
  let bytesWrittenPayload = 0;
  let usedZip64 = false;
  const centralRecords: WrittenCentralRecord[] = [];

  const writeAll = async (buf: Uint8Array): Promise<void> => {
    let written = 0;
    while (written < buf.byteLength) {
      const res = await fh.write(buf, written, buf.byteLength - written, Number(offset));
      written += res.bytesWritten;
      offset += BigInt(res.bytesWritten);
    }
  };

  try {
    for (let i = 0; i < prepared.length; i++) {
      if (opts.signal?.aborted) throw new Error('ZIP64 export cancelled.');
      const item = prepared[i];
      const nameBuf = Buffer.from(item.zipPath, 'utf8');
      const { dosTime, dosDate } = toDosTimeDate(item.mtime);
      const localOffset = offset;
      const sizeBig = BigInt(item.size);
      const needZip64Size = sizeBig >= threshold;
      const needZip64Offset = localOffset >= threshold;
      if (needZip64Size || needZip64Offset) usedZip64 = true;

      // Local File Header extra field (ZIP64 extended information when size >= threshold)
      let lfhExtra = Buffer.alloc(0);
      if (needZip64Size) {
        lfhExtra = Buffer.alloc(20);
        lfhExtra.writeUInt16LE(0x0001, 0); // ZIP64 Extended Information Extra Field tag
        lfhExtra.writeUInt16LE(16, 2); // data size: uncomp(8) + comp(8)
        lfhExtra.writeBigUInt64LE(sizeBig, 4);
        lfhExtra.writeBigUInt64LE(sizeBig, 12);
      }

      const lfh = Buffer.alloc(30);
      lfh.writeUInt32LE(0x04034b50, 0); // local file header signature
      lfh.writeUInt16LE(needZip64Size ? 45 : 20, 4); // version needed to extract
      lfh.writeUInt16LE(0x0800, 6); // UTF-8 filename flag (no Data Descriptor needed)
      lfh.writeUInt16LE(0, 8); // compression method: 0 = STORE
      lfh.writeUInt16LE(dosTime, 10);
      lfh.writeUInt16LE(dosDate, 12);
      lfh.writeUInt32LE(0, 14); // CRC-32 placeholder (patched right after streaming!)
      lfh.writeUInt32LE(needZip64Size ? 0xffffffff : item.size, 18); // compressed size
      lfh.writeUInt32LE(needZip64Size ? 0xffffffff : item.size, 22); // uncompressed size
      lfh.writeUInt16LE(nameBuf.byteLength, 26);
      lfh.writeUInt16LE(lfhExtra.byteLength, 28);

      await writeAll(lfh);
      await writeAll(nameBuf);
      if (lfhExtra.byteLength) await writeAll(lfhExtra);

      let runningCrc = 0;
      if (item.bytes) {
        runningCrc = crc32(item.bytes);
        await writeAll(item.bytes);
        bytesWrittenPayload += item.bytes.byteLength;
        opts.onProgress?.({
          entryIndex: i,
          entryCount: prepared.length,
          entryName: item.zipPath,
          bytesWritten: bytesWrittenPayload,
          totalBytes: totalPayloadBytes,
        });
      } else if (item.absPath) {
        let lastReportBytes = bytesWrittenPayload;
        const rs = createReadStream(item.absPath, { highWaterMark: CHUNK_SIZE });
        for await (const chunk of rs) {
          if (opts.signal?.aborted) {
            rs.destroy();
            throw new Error('ZIP64 export cancelled.');
          }
          const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
          runningCrc = crc32(buf, runningCrc);
          await writeAll(buf);
          bytesWrittenPayload += buf.byteLength;
          if (bytesWrittenPayload - lastReportBytes >= 1024 * 1024) {
            lastReportBytes = bytesWrittenPayload;
            opts.onProgress?.({
              entryIndex: i,
              entryCount: prepared.length,
              entryName: item.zipPath,
              bytesWritten: bytesWrittenPayload,
              totalBytes: totalPayloadBytes,
            });
          }
        }
        opts.onProgress?.({
          entryIndex: i,
          entryCount: prepared.length,
          entryName: item.zipPath,
          bytesWritten: bytesWrittenPayload,
          totalBytes: totalPayloadBytes,
        });
      }

      // Patch the exact CRC-32 back into the Local File Header (offset + 14)
      const crcBuf = Buffer.alloc(4);
      crcBuf.writeUInt32LE(runningCrc >>> 0, 0);
      await fh.write(crcBuf, 0, 4, Number(localOffset + 14n));

      centralRecords.push({
        nameBuf,
        dosTime,
        dosDate,
        crc: runningCrc >>> 0,
        size: sizeBig,
        localOffset,
        unixMode: item.unixMode,
        needZip64Size,
        needZip64Offset,
      });
    }

    // Write Central Directory
    const cdStartOffset = offset;
    for (const rec of centralRecords) {
      const extraParts: Buffer[] = [];
      if (rec.needZip64Size) {
        const b = Buffer.alloc(16);
        b.writeBigUInt64LE(rec.size, 0);
        b.writeBigUInt64LE(rec.size, 8);
        extraParts.push(b);
      }
      if (rec.needZip64Offset) {
        const b = Buffer.alloc(8);
        b.writeBigUInt64LE(rec.localOffset, 0);
        extraParts.push(b);
      }
      let cdExtra = Buffer.alloc(0);
      if (extraParts.length > 0) {
        const payload = Buffer.concat(extraParts);
        cdExtra = Buffer.alloc(4 + payload.byteLength);
        cdExtra.writeUInt16LE(0x0001, 0);
        cdExtra.writeUInt16LE(payload.byteLength, 2);
        payload.copy(cdExtra, 4);
      }

      const cdh = Buffer.alloc(46);
      cdh.writeUInt32LE(0x02014b50, 0); // central directory header signature
      cdh.writeUInt16LE((3 << 8) | (cdExtra.byteLength ? 45 : 20), 4); // version made by: Unix (3)
      cdh.writeUInt16LE(cdExtra.byteLength ? 45 : 20, 6); // version needed
      cdh.writeUInt16LE(0x0800, 8); // UTF-8 filename flag
      cdh.writeUInt16LE(0, 10); // STORE
      cdh.writeUInt16LE(rec.dosTime, 12);
      cdh.writeUInt16LE(rec.dosDate, 14);
      cdh.writeUInt32LE(rec.crc, 16);
      cdh.writeUInt32LE(rec.needZip64Size ? 0xffffffff : Number(rec.size), 20);
      cdh.writeUInt32LE(rec.needZip64Size ? 0xffffffff : Number(rec.size), 24);
      cdh.writeUInt16LE(rec.nameBuf.byteLength, 28);
      cdh.writeUInt16LE(cdExtra.byteLength, 30);
      cdh.writeUInt16LE(0, 32); // file comment length
      cdh.writeUInt16LE(0, 34); // disk number start
      cdh.writeUInt16LE(0, 36); // internal file attrs
      // External file attributes: POSIX regular file (0100000) | mode in upper 16 bits
      const posixMode = ((0o100000 | rec.unixMode) << 16) >>> 0;
      cdh.writeUInt32LE(posixMode, 38);
      cdh.writeUInt32LE(rec.needZip64Offset ? 0xffffffff : Number(rec.localOffset), 42);

      await writeAll(cdh);
      await writeAll(rec.nameBuf);
      if (cdExtra.byteLength) await writeAll(cdExtra);
    }

    const cdSize = offset - cdStartOffset;
    const entryCountBig = BigInt(centralRecords.length);
    const needZip64Eocd =
      usedZip64
      || entryCountBig >= 0xffffn
      || cdSize >= threshold
      || cdStartOffset >= threshold;
    if (needZip64Eocd) usedZip64 = true;

    if (needZip64Eocd) {
      const zip64EocdOffset = offset;
      const zip64Eocd = Buffer.alloc(56);
      zip64Eocd.writeUInt32LE(0x06064b50, 0); // ZIP64 EOCD signature
      zip64Eocd.writeBigUInt64LE(44n, 4); // size of remaining record (56 - 12)
      zip64Eocd.writeUInt16LE((3 << 8) | 45, 12); // version made by
      zip64Eocd.writeUInt16LE(45, 14); // version needed
      zip64Eocd.writeUInt32LE(0, 16); // disk number
      zip64Eocd.writeUInt32LE(0, 20); // disk with start of CD
      zip64Eocd.writeBigUInt64LE(entryCountBig, 24);
      zip64Eocd.writeBigUInt64LE(entryCountBig, 32);
      zip64Eocd.writeBigUInt64LE(cdSize, 40);
      zip64Eocd.writeBigUInt64LE(cdStartOffset, 48);
      await writeAll(zip64Eocd);

      const zip64Locator = Buffer.alloc(20);
      zip64Locator.writeUInt32LE(0x07064b50, 0); // ZIP64 EOCD locator signature
      zip64Locator.writeUInt32LE(0, 4); // disk with ZIP64 EOCD
      zip64Locator.writeBigUInt64LE(zip64EocdOffset, 8);
      zip64Locator.writeUInt32LE(1, 16); // total number of disks
      await writeAll(zip64Locator);
    }

    const eocd = Buffer.alloc(22);
    eocd.writeUInt32LE(0x06054b50, 0); // EOCD signature
    eocd.writeUInt16LE(0, 4); // disk number
    eocd.writeUInt16LE(0, 6); // disk with CD
    eocd.writeUInt16LE(entryCountBig >= 0xffffn ? 0xffff : Number(entryCountBig), 8);
    eocd.writeUInt16LE(entryCountBig >= 0xffffn ? 0xffff : Number(entryCountBig), 10);
    eocd.writeUInt32LE(cdSize >= threshold ? 0xffffffff : Number(cdSize), 12);
    eocd.writeUInt32LE(cdStartOffset >= threshold ? 0xffffffff : Number(cdStartOffset), 16);
    eocd.writeUInt16LE(0, 20); // comment length
    await writeAll(eocd);

    await fh.close();
    renameSync(tmpZip, absDest);

    return {
      zipPath: absDest,
      entryCount: centralRecords.length,
      totalBytes: Number(offset),
      usedZip64,
    };
  } catch (err) {
    try { await fh.close(); } catch { /* ignore */ }
    try { if (existsSync(tmpZip)) rmSync(tmpZip, { force: true }); } catch { /* ignore */ }
    throw err;
  }
}
