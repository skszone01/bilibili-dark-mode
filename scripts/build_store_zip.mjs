#!/usr/bin/env node
/**
 * Zero-dependency Chrome Web Store & Microsoft Edge Add-ons ZIP packager.
 * Uses only Node.js built-ins: node:fs, node:path, node:url, node:zlib.
 *
 * Usage:
 *   node scripts/build_store_zip.mjs
 *
 * Output:
 *   dist/bilibili-dark-mode-v<version>.zip
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, '..');
const MANIFEST_PATH = path.join(PROJECT_ROOT, 'manifest.json');
const DIST_DIR = path.join(PROJECT_ROOT, 'dist');

const RUNTIME_FILES = Object.freeze([
  'manifest.json',
  '_locales/en/messages.json',
  '_locales/th/messages.json',
  'shared/config.js',
  'shared/i18n.js',
  'content.js',
  'dark-mode.css',
  'popup.html',
  'popup.css',
  'popup.js',
  'icons/icon16.png',
  'icons/icon32.png',
  'icons/icon48.png',
  'icons/icon128.png',
]);

const FORBIDDEN_PREFIXES = Object.freeze([
  'tests/',
  'scripts/',
  'store/',
  'dist/',
  '.git/',
]);

const FORBIDDEN_EXACT = new Set(['README.md', '.gitignore', 'package.json']);

const LOCAL_FILE_HEADER_SIG = 0x04034b50;
const CENTRAL_DIR_HEADER_SIG = 0x02014b50;
const EOCD_SIG = 0x06054b50;
const UTF8_FLAG = 0x0800;
const ZIP_VERSION_NEEDED = 20;
const ZIP_VERSION_MADE_BY = (3 << 8) | 20; // Unix + ZIP 2.0
const UNIX_FILE_EXTERNAL_ATTR = (0o100644 << 16) >>> 0;

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buffer) {
  let c = 0xffffffff;
  for (let i = 0; i < buffer.length; i += 1) {
    c = CRC_TABLE[(c ^ buffer[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function toDosDateTime(date) {
  const d = date instanceof Date && !Number.isNaN(date.getTime()) ? date : new Date();
  const year = Math.min(Math.max(d.getFullYear(), 1980), 2107);
  const month = d.getMonth() + 1;
  const day = d.getDate();
  const hours = d.getHours();
  const minutes = d.getMinutes();
  const seconds = Math.floor(d.getSeconds() / 2);

  const dosTime = ((hours & 0x1f) << 11) | ((minutes & 0x3f) << 5) | (seconds & 0x1f);
  const dosDate = (((year - 1980) & 0x7f) << 9) | ((month & 0x0f) << 5) | (day & 0x1f);
  return { dosTime, dosDate };
}

function normalizePosixEntryPath(relPath) {
  const normalized = String(relPath).replace(/\\/g, '/').replace(/^\/+/, '');
  if (!normalized || normalized.includes('\\') || normalized.includes('..')) {
    throw new Error(`Unsafe ZIP entry path: ${relPath}`);
  }
  return normalized;
}

function encodeZip(entries) {
  const localChunks = [];
  const centralChunks = [];
  let offset = 0;

  for (const entry of entries) {
    const entryName = normalizePosixEntryPath(entry.name);
    const nameBuf = Buffer.from(entryName, 'utf8');
    const rawData = entry.data;
    const rawCrc = crc32(rawData);
    const deflated = zlib.deflateRawSync(rawData, { level: 9 });

    const useDeflate = deflated.length < rawData.length;
    const method = useDeflate ? 8 : 0;
    const payload = useDeflate ? deflated : rawData;
    const { dosTime, dosDate } = toDosDateTime(entry.mtime);

    // Local File Header (30 bytes + filename)
    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(LOCAL_FILE_HEADER_SIG, 0);
    localHeader.writeUInt16LE(ZIP_VERSION_NEEDED, 4);
    localHeader.writeUInt16LE(UTF8_FLAG, 6);
    localHeader.writeUInt16LE(method, 8);
    localHeader.writeUInt16LE(dosTime, 10);
    localHeader.writeUInt16LE(dosDate, 12);
    localHeader.writeUInt32LE(rawCrc, 14);
    localHeader.writeUInt32LE(payload.length, 18);
    localHeader.writeUInt32LE(rawData.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28); // extra field length

    localChunks.push(localHeader, nameBuf, payload);

    // Central Directory File Header (46 bytes + filename)
    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(CENTRAL_DIR_HEADER_SIG, 0);
    centralHeader.writeUInt16LE(ZIP_VERSION_MADE_BY, 4);
    centralHeader.writeUInt16LE(ZIP_VERSION_NEEDED, 6);
    centralHeader.writeUInt16LE(UTF8_FLAG, 8);
    centralHeader.writeUInt16LE(method, 10);
    centralHeader.writeUInt16LE(dosTime, 12);
    centralHeader.writeUInt16LE(dosDate, 14);
    centralHeader.writeUInt32LE(rawCrc, 16);
    centralHeader.writeUInt32LE(payload.length, 20);
    centralHeader.writeUInt32LE(rawData.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30); // extra field length
    centralHeader.writeUInt16LE(0, 32); // file comment length
    centralHeader.writeUInt16LE(0, 34); // disk number start
    centralHeader.writeUInt16LE(0, 36); // internal file attributes
    centralHeader.writeUInt32LE(UNIX_FILE_EXTERNAL_ATTR, 38);
    centralHeader.writeUInt32LE(offset, 42);

    centralChunks.push(centralHeader, nameBuf);
    offset += localHeader.length + nameBuf.length + payload.length;
  }

  const centralDirBuffer = Buffer.concat(centralChunks);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(EOCD_SIG, 0);
  eocd.writeUInt16LE(0, 4); // disk number
  eocd.writeUInt16LE(0, 6); // central dir start disk
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralDirBuffer.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20); // archive comment length

  return Buffer.concat([...localChunks, centralDirBuffer, eocd]);
}

function verifyZipArchive(zipBuffer, expectedFiles) {
  if (zipBuffer.length < 22) {
    throw new Error('ZIP verification failed: archive too small');
  }

  // Verify leading magic bytes PK\x03\x04
  if (
    zipBuffer[0] !== 0x50 ||
    zipBuffer[1] !== 0x4b ||
    zipBuffer[2] !== 0x03 ||
    zipBuffer[3] !== 0x04
  ) {
    throw new Error('ZIP verification failed: missing PK\\x03\\x04 magic bytes');
  }

  // Locate End of Central Directory (comment length is 0 -> last 22 bytes)
  const eocdOffset = zipBuffer.length - 22;
  if (zipBuffer.readUInt32LE(eocdOffset) !== EOCD_SIG) {
    throw new Error('ZIP verification failed: invalid EOCD signature');
  }

  const diskEntries = zipBuffer.readUInt16LE(eocdOffset + 8);
  const totalEntries = zipBuffer.readUInt16LE(eocdOffset + 10);
  const centralDirSize = zipBuffer.readUInt32LE(eocdOffset + 12);
  const centralDirOffset = zipBuffer.readUInt32LE(eocdOffset + 16);

  if (diskEntries !== expectedFiles.length || totalEntries !== expectedFiles.length) {
    throw new Error(
      `ZIP verification failed: central directory count mismatch (expected ${expectedFiles.length}, got ${totalEntries})`
    );
  }
  if (centralDirOffset + centralDirSize !== eocdOffset) {
    throw new Error('ZIP verification failed: central directory bounds mismatch');
  }

  const parsedEntries = [];
  let cursor = centralDirOffset;
  for (let i = 0; i < totalEntries; i += 1) {
    if (zipBuffer.readUInt32LE(cursor) !== CENTRAL_DIR_HEADER_SIG) {
      throw new Error(`ZIP verification failed: invalid central directory signature at entry ${i}`);
    }

    const flags = zipBuffer.readUInt16LE(cursor + 8);
    const method = zipBuffer.readUInt16LE(cursor + 10);
    const storedCrc = zipBuffer.readUInt32LE(cursor + 16);
    const compSize = zipBuffer.readUInt32LE(cursor + 20);
    const uncompSize = zipBuffer.readUInt32LE(cursor + 24);
    const nameLen = zipBuffer.readUInt16LE(cursor + 28);
    const extraLen = zipBuffer.readUInt16LE(cursor + 30);
    const commentLen = zipBuffer.readUInt16LE(cursor + 32);
    const localOffset = zipBuffer.readUInt32LE(cursor + 42);

    const entryName = zipBuffer.subarray(cursor + 46, cursor + 46 + nameLen).toString('utf8');
    cursor += 46 + nameLen + extraLen + commentLen;

    if ((flags & UTF8_FLAG) === 0) {
      throw new Error(`ZIP verification failed: UTF-8 flag missing on ${entryName}`);
    }
    if (entryName.includes('\\')) {
      throw new Error(`ZIP verification failed: backslash found in entry path ${entryName}`);
    }
    if (
      FORBIDDEN_EXACT.has(entryName) ||
      FORBIDDEN_PREFIXES.some((prefix) => entryName.startsWith(prefix))
    ) {
      throw new Error(`ZIP verification failed: forbidden non-runtime entry included (${entryName})`);
    }

    // Verify matching local file header & payload integrity
    if (zipBuffer.readUInt32LE(localOffset) !== LOCAL_FILE_HEADER_SIG) {
      throw new Error(`ZIP verification failed: invalid local header for ${entryName}`);
    }
    const localNameLen = zipBuffer.readUInt16LE(localOffset + 26);
    const localExtraLen = zipBuffer.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + localNameLen + localExtraLen;
    const payload = zipBuffer.subarray(dataStart, dataStart + compSize);

    let inflated;
    if (method === 8) {
      inflated = zlib.inflateRawSync(payload);
    } else if (method === 0) {
      inflated = payload;
    } else {
      throw new Error(`ZIP verification failed: unsupported compression method ${method} on ${entryName}`);
    }

    if (inflated.length !== uncompSize) {
      throw new Error(`ZIP verification failed: size mismatch on ${entryName}`);
    }
    if (crc32(inflated) !== storedCrc) {
      throw new Error(`ZIP verification failed: CRC32 mismatch on ${entryName}`);
    }

    parsedEntries.push({
      name: entryName,
      method,
      compressedBytes: compSize,
      uncompressedBytes: uncompSize,
    });
  }

  const expectedSet = new Set(expectedFiles);
  for (const item of parsedEntries) {
    if (!expectedSet.has(item.name)) {
      throw new Error(`ZIP verification failed: unexpected entry ${item.name}`);
    }
  }

  return parsedEntries;
}

function readManifestVersion() {
  if (!fs.existsSync(MANIFEST_PATH)) {
    throw new Error(`manifest.json not found at ${MANIFEST_PATH}`);
  }
  const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));
  const version = typeof manifest.version === 'string' ? manifest.version.trim() : '';
  if (!/^\d+\.\d+\.\d+(?:\.\d+)?$/.test(version)) {
    throw new Error(`Invalid manifest.json version: "${version}"`);
  }
  return version;
}

function main() {
  const version = readManifestVersion();

  const missing = [];
  const entries = [];
  let totalRawBytes = 0;

  for (const relPath of RUNTIME_FILES) {
    const posixPath = normalizePosixEntryPath(relPath);
    const absPath = path.join(PROJECT_ROOT, ...posixPath.split('/'));
    if (!fs.existsSync(absPath)) {
      missing.push(posixPath);
      continue;
    }
    const stat = fs.statSync(absPath);
    if (!stat.isFile() || stat.size === 0) {
      missing.push(`${posixPath} (empty or not a file)`);
      continue;
    }
    const data = fs.readFileSync(absPath);
    totalRawBytes += data.length;
    entries.push({
      name: posixPath,
      data,
      mtime: stat.mtime,
    });
  }

  if (missing.length > 0) {
    throw new Error(
      `Cannot build store ZIP — missing required runtime file(s):\n  - ${missing.join('\n  - ')}`
    );
  }

  const zipBuffer = encodeZip(entries);
  fs.mkdirSync(DIST_DIR, { recursive: true });
  const zipFilename = `bilibili-dark-mode-v${version}.zip`;
  const zipPath = path.join(DIST_DIR, zipFilename);
  fs.writeFileSync(zipPath, zipBuffer);

  // Read back from disk and verify structure, whitelist, and CRC32 integrity
  const diskBuffer = fs.readFileSync(zipPath);
  const verified = verifyZipArchive(diskBuffer, RUNTIME_FILES);

  console.log(`Built store package: ${zipPath}`);
  console.log(`Manifest version:    v${version}`);
  console.log('Included runtime files:');
  for (const item of verified) {
    const modeLabel = item.method === 8 ? 'deflate' : 'store  ';
    console.log(
      `  [${modeLabel}] ${item.name.padEnd(28)} ${String(item.uncompressedBytes).padStart(7)} B -> ${String(item.compressedBytes).padStart(7)} B`
    );
  }
  console.log('---');
  console.log(
    `Verified OK: ${verified.length} files | ${totalRawBytes} B uncompressed -> ${diskBuffer.length} B ZIP (magic PK\\x03\\x04, UTF-8, POSIX paths)`
  );
}

main();
