import {gzipSync} from 'node:zlib';

// Local USTAR fixtures let tests vary one field without invalidating every
// checksum. No system tar, Git checkout or network access is required.
export function entry(name, data = '', type = '0', setHeader) {
  const header = Buffer.alloc(512), body = Buffer.from(data);
  header.write(name,0,'latin1');
  header.write(body.length.toString(8).padStart(11,'0'),124);
  header.fill(32,148,156);
  header.write(type,156);
  header.write('ustar\x0000',257);
  setHeader?.(header);
  const sum = header.reduce((total,b) => total+b,0);
  header.write(sum.toString(8).padStart(6,'0')+'\0 ',148);
  return Buffer.concat([header,body,Buffer.alloc((512-body.length%512)%512)]);
}
export const end = Buffer.alloc(1024);
export const gzip = (...entries) => gzipSync(Buffer.concat(entries));
export const archive = (...entries) => gzip(...entries,end);
