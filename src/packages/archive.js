import { gunzipSync } from 'node:zlib';

export const MAX_ARCHIVE_BYTES = 8 * 1024 * 1024;
const MAX_TAR_BYTES = 32 * 1024 * 1024;
const MAX_FILE_BYTES = 8 * 1024 * 1024;
const BLOCK = 512;
const zeros = Buffer.alloc(BLOCK);

function reject(reason) {
  throw Error('Invalid app archive (' + reason + ')');
}

// Latin-1 preserves every input byte. ASCII decoding would mask high bits,
// potentially turning an unsupported name into a different, valid path.
function field(header, offset, width) {
  const bytes = header.subarray(offset, offset+width);
  const end = bytes.indexOf(0);
  if (end < 0) return bytes.toString('latin1');
  if (bytes.subarray(end).some(Boolean)) reject('invalid name padding');
  return bytes.toString('latin1',0,end);
}

function octal(header, offset, width, optional = false) {
  const text = header.toString('latin1',offset,offset+width);
  if (optional && /^[ \0]+$/.test(text)) return 0;
  const match = /^ *([0-7]+)[ \0]*$/.exec(text);
  if (!match) reject('invalid numeric field');
  return Number.parseInt(match[1],8);
}

function checkHeader(header) {
  let sum = 0;
  for (let i = 0; i < BLOCK; i++) sum += i >= 148 && i < 156 ? 32 : header[i];
  if (octal(header,148,8) !== sum) reject('header checksum');
  if (header.toString('latin1',257,265) !== 'ustar\x0000' || header.subarray(500).some(Boolean))
    reject('expected USTAR');
  if (header.subarray(157,257).some(Boolean) || octal(header,329,8,true) || octal(header,337,8,true))
    reject('links and devices are unsupported');
  // Validate but never apply owner, mode or time metadata.
  for (const offset of [100,108,116]) octal(header,offset,8,true);
  octal(header,136,12,true);
}

function portable(part) {
  return /^[a-zA-Z0-9._@+ -]+$/.test(part) && !/^ |[. ]$/.test(part) &&
    !/^(?:con|prn|aux|nul|com[0-9]|lpt[0-9]) *(?:\.|$)/i.test(part);
}

// Index implied parent directories as well. A later file may neither replace
// one nor reuse an earlier directory spelling with different capitalization.
function register(paths, parts, directory) {
  let path = '';
  for (let i = 0; i < parts.length; i++) {
    path += (i ? '/' : '') + parts[i];
    const key = path.toLowerCase();
    const last = i === parts.length-1;
    const dir = !last || directory;
    const previous = paths.get(key);
    if (previous && (previous.path !== path || previous.dir !== dir || (last && previous.explicit)))
      reject('conflicting paths');
    if (!previous || last) paths.set(key,{path,dir,explicit:last});
  }
}

// Read data only. No temporary extraction, manifest execution or npm hooks.
// Accept npm pack and the single global commit comment emitted by Git.
export function readArchive(bytes) {
  if (!(bytes instanceof Uint8Array) || !bytes.byteLength || bytes.byteLength > MAX_ARCHIVE_BYTES)
    reject('compressed size');
  let decoded;
  try { decoded = gunzipSync(bytes,{maxOutputLength:MAX_TAR_BYTES,info:true}); }
  catch { reject('invalid or oversized gzip'); }
  const tar = decoded.buffer;
  if (decoded.engine.bytesWritten !== bytes.byteLength || tar.length % BLOCK)
    reject('truncated archive or trailing data');

  const files = new Map(), paths = new Map();
  let wrapper, count = 0;
  for (let offset = 0; offset < tar.length;) {
    const header = tar.subarray(offset,offset+BLOCK);
    if (header.equals(zeros)) {
      if (tar.length-offset < 2*BLOCK || tar.subarray(offset).some(Boolean)) reject('invalid tar end');
      if (!files.has('taf.json') || files.size < 2) reject('expected taf.json and a payload');
      return files;
    }
    if (++count > 2048) reject('too many entries');
    checkHeader(header);
    const size = octal(header,124,12);
    const start = offset+BLOCK;
    offset = start + Math.ceil(size/BLOCK)*BLOCK;
    if (size > MAX_FILE_BYTES || offset > tar.length) reject('invalid file size');
    if (tar.subarray(start+size,offset).some(Boolean)) reject('invalid file padding');
    const content = tar.subarray(start,start+size);
    const type = String.fromCharCode(header[156]);
    const name = field(header,0,100);
    const prefix = field(header,345,155);
    if (type === 'g') {
      if (count !== 1 || prefix || name !== 'pax_global_header' || (size !== 52 && size !== 76) ||
          !/^(52 comment=[a-f0-9]{40}|76 comment=[a-f0-9]{64})\n$/.test(content.toString('latin1')))
        reject('unsupported global metadata');
      continue;
    }
    const directory = type === '5';
    if (directory ? size !== 0 : type !== '\0' && type !== '0') reject('unsupported entry type');
    const path = prefix ? prefix+'/'+name : name;
    const parts = (directory && path.endsWith('/') ? path.slice(0,-1) : path).split('/');
    if (!name || !parts.every(portable) || parts.length > 33) reject('unsafe path');
    wrapper ??= parts[0];
    if (wrapper !== parts[0] || (!directory && parts.length === 1)) reject('expected one wrapper directory');
    const relative = parts.slice(1).join('/');
    if (relative.length > 240) reject('path too long');
    register(paths,parts,directory);
    if (!directory) {
      if (relative === 'taf.json' && size > 8192) reject('oversized descriptor');
      files.set(relative,content);
    }
  }
  reject('missing tar end');
}
