// The part of Buffer that reaches a page. Cell sessions exchange objects, so
// bytes only appear in size limits, CP437 art and a few control constants.
const encoder = new TextEncoder(), decoder = new TextDecoder();
export class Buffer extends Uint8Array {
  static from(value,encoding = 'utf8') {
    if (typeof value !== 'string') return new Buffer(value);
    if (encoding === 'utf8' || encoding === 'utf-8') return new Buffer(encoder.encode(value));
    if (encoding === 'ascii' || encoding === 'latin1' || encoding === 'binary') return Buffer.of(...[...value].map(ch => ch.charCodeAt(0)&255));
    if (encoding === 'hex') return Buffer.of(...(value.match(/[\da-f]{2}/gi) ?? []).map(pair => parseInt(pair,16)));
    if (encoding === 'base64') return Buffer.from(atob(value),'latin1');
    throw TypeError('Unsupported encoding in a page: '+encoding);
  }
  static alloc(size,fill = 0) { return new Buffer(size).fill(fill); }
  static byteLength(value) { return typeof value === 'string' ? encoder.encode(value).length : value.byteLength; }
  static isBuffer(value) { return value instanceof Buffer; }
  static concat(list,length = list.reduce((n,part) => n+part.length,0)) {
    const out = new Buffer(length);
    let at = 0;
    for (const part of list) { out.set(part.subarray(0,length-at),at); at += part.length; if (at >= length) break; }
    return out;
  }
  toString(encoding = 'utf8') {
    if (encoding === 'utf8' || encoding === 'utf-8') return decoder.decode(this);
    if (encoding === 'hex') return Array.from(this,b => b.toString(16).padStart(2,'0')).join('');
    const text = Array.from(this,b => String.fromCharCode(b)).join('');
    if (encoding === 'base64') return btoa(text);
    if (encoding === 'ascii' || encoding === 'latin1' || encoding === 'binary') return text;
    throw TypeError('Unsupported encoding in a page: '+encoding);
  }
}
export default {Buffer};
