// Messages between the browser and a fast engine: a length, JSON, then raw bytes.
const MAX = 64*1024*1024;

export function pack(message) {
  const raw = message.value?.bytes, plain = raw ? {...message,value:{...message.value,bytes:undefined}} : message;
  const text = Buffer.from(JSON.stringify(plain)), head = Buffer.alloc(8);
  head.writeUInt32LE(text.length,0);
  head.writeUInt32LE(raw?.length ?? 0,4);
  return Buffer.concat(raw ? [head,text,raw] : [head,text]);
}
/** Feed it chunks. Calls back once per whole message. */
export function unpacker(deliver) {
  let chunks = [], size = 0;
  return chunk=>{
    chunks.push(chunk);
    size += chunk.length;
    while (size >= 8) {
      if (chunks[0].length < 8) chunks = [Buffer.concat(chunks)];
      const a = chunks[0].readUInt32LE(0), b = chunks[0].readUInt32LE(4), need = 8+a+b;
      if (need > MAX) throw new Error('Message too large');
      if (size < need) return;
      const all = chunks.length > 1 ? Buffer.concat(chunks) : chunks[0], message = JSON.parse(all.toString('utf8',8,8+a));
      if (b) message.value.bytes = new Uint8Array(all.subarray(8+a,need));
      chunks = all.length > need ? [all.subarray(need)] : [];
      size = all.length-need;
      deliver(message);
    }
  };
}
