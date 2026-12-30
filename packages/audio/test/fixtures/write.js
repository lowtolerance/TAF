// Build small MOD, S3M and XM files in memory. Tests need no third-party music.
// song: {title, channels, speed, tempo, orders, patterns:[rows[cells]], instruments}
// cell: {n note (1 = C-0, 49 = C-4), i instrument, v volume, f effect number, p parameter, x XM volume column}
const put = (b,at,s,n) => { for (let i = 0; i < Math.min(n,s.length); i++) b[at+i] = s.charCodeAt(i); };
const whole = x => Math.max(-128,Math.min(127,Math.round(x*127)));

export function writeMod({title = '', channels = 4, orders, patterns, instruments}) {
  const parts = [new Uint8Array(1084)], head = parts[0];
  put(head,0,title,20);
  instruments.forEach((s,i) => {
    const h = 20+i*30, w = (o,v) => { head[h+o] = v>>8; head[h+o+1] = v; };
    put(head,h,s.name ?? '',22); w(22,s.data.length>>1); head[h+24] = (s.fine ?? 0)&15; head[h+25] = s.volume ?? 64;
    w(26,(s.start ?? 0)>>1); w(28,s.loop ? s.loop>>1 : 1);
  });
  head[950] = orders.length; head[951] = 127; head.set(orders,952);
  put(head,1080,channels === 4 ? 'M.K.' : channels+'CHN',4);
  for (const rows of patterns) {
    const b = new Uint8Array(64*channels*4);
    for (let r = 0; r < 64; r++) for (let c = 0; c < channels; c++) {
      const e = rows[r]?.[c]; if (!e) continue;
      const at = (r*channels+c)*4, period = e.n ? Math.round(428*2**((49-e.n)/12)) : 0;
      b[at] = (e.i ?? 0)&0xf0|period>>8; b[at+1] = period; b[at+2] = ((e.i ?? 0)&15)<<4|(e.f ?? 0); b[at+3] = e.p ?? 0;
    }
    parts.push(b);
  }
  for (const s of instruments) parts.push(Uint8Array.from(s.data,whole));
  return join(parts);
}

export function writeXm({title = '', channels = 4, speed = 6, tempo = 125, orders, patterns, instruments, linear = true, restart = 0}) {
  const head = new Uint8Array(336), v = new DataView(head.buffer);
  put(head,0,'Extended Module: ',17); put(head,17,title.padEnd(20),20); head[37] = 0x1a; put(head,38,'TAF audio'.padEnd(20),20);
  v.setUint16(58,0x104,true); v.setUint32(60,276,true);
  [orders.length,restart,channels,patterns.length,instruments.length,linear ? 1 : 0,speed,tempo].forEach((n,i) => v.setUint16(64+i*2,n,true));
  head.set(orders,80);
  const parts = [head];
  for (const rows of patterns) {
    const cells = [];
    for (const row of rows) for (let c = 0; c < channels; c++) {
      const e = row?.[c] ?? {}, x = e.x ?? (e.v === undefined ? 0 : e.v+16);
      const values = [e.n ?? 0,e.i ?? 0,x,e.f ?? 0,e.p ?? 0], mask = values.reduce((m,n,i) => m|(n ? 1<<i : 0),128);
      cells.push(mask,...values.filter(Boolean));
    }
    const h = new Uint8Array(9), w = new DataView(h.buffer);
    w.setUint32(0,9,true); w.setUint16(5,rows.length,true); w.setUint16(7,cells.length,true);
    parts.push(h,Uint8Array.from(cells));
  }
  for (const s of instruments) {
    const h = new Uint8Array(263+40), w = new DataView(h.buffer);
    w.setUint32(0,263,true); put(h,4,s.name ?? '',22); w.setUint16(27,1,true); w.setUint32(29,40,true);
    const envelope = (e,at,count,o) => {
      if (!e) return;
      e.points.forEach(([x,y],i) => { w.setUint16(at+i*4,x,true); w.setUint16(at+i*4+2,y,true); });
      h[count] = e.points.length; h[o[0]] = e.sustain ?? 0; h[o[0]+1] = e.loop?.[0] ?? 0; h[o[0]+2] = e.loop?.[1] ?? 0;
      h[o[1]] = 1|(e.sustain === undefined ? 0 : 2)|(e.loop ? 4 : 0);
    };
    envelope(s.envelope,129,225,[227,233]); envelope(s.panning,177,226,[230,234]);
    if (s.vibrato) h.set([s.vibrato.type ?? 0,s.vibrato.sweep ?? 0,s.vibrato.depth,s.vibrato.rate],235);
    w.setUint16(239,s.fadeout ?? 0,true);
    const at = 263, n = s.data.length, wide = !s.eight;
    w.setUint32(at,n*(wide ? 2 : 1),true); w.setUint32(at+4,(s.start ?? 0)*(wide ? 2 : 1),true); w.setUint32(at+8,(s.loop ?? 0)*(wide ? 2 : 1),true);
    h[at+12] = s.volume ?? 64; h[at+13] = s.fine ?? 0; h[at+14] = (s.loop ? s.pingpong ? 2 : 1 : 0)|(wide ? 16 : 0); h[at+15] = s.pan ?? 128; h[at+16] = s.relative ?? 0;
    const d = new Uint8Array(n*(wide ? 2 : 1)), q = new DataView(d.buffer);
    let old = 0;
    for (let i = 0; i < n; i++) {
      const x = wide ? Math.round(Math.max(-1,Math.min(1,s.data[i]))*32767) : whole(s.data[i]);
      if (wide) q.setInt16(i*2,(x-old)<<16>>16,true); else d[i] = x-old;
      old = x;
    }
    parts.push(h,d);
  }
  return join(parts);
}

export function writeS3m({title = '', channels = 4, speed = 6, tempo = 125, orders, patterns, instruments}) {
  const list = [...orders,255]; if (list.length%2) list.push(255);
  const base = 96+list.length+(instruments.length+patterns.length)*2, chunks = [];
  let at = Math.ceil(base/16)*16;
  const add = b => { const here = at; chunks.push([here,b]); at = Math.ceil((at+b.length)/16)*16; return here/16; };
  const packed = patterns.map(rows => {
    const out = [0,0];
    for (let r = 0; r < 64; r++) {
      (rows[r] ?? []).forEach((e,c) => {
        if (!e) return;
        const note = e.n || e.i, what = c|(note ? 32 : 0)|(e.v !== undefined ? 64 : 0)|(e.f ? 128 : 0);
        out.push(what);
        if (note) out.push(e.n === 254 ? 254 : e.n ? ((e.n-1)/12|0)<<4|(e.n-1)%12 : 255,e.i ?? 0);
        if (e.v !== undefined) out.push(e.v);
        if (e.f) out.push(e.f,e.p ?? 0);
      });
      out.push(0);
    }
    out[0] = out.length&255; out[1] = out.length>>8;
    return Uint8Array.from(out);
  });
  const headers = instruments.map(s => {
    const where = add(Uint8Array.from(s.data,x => whole(x)+128)), h = new Uint8Array(80), v = new DataView(h.buffer);
    h[0] = 1; h[13] = where>>16; v.setUint16(14,where,true); v.setUint32(16,s.data.length,true);
    v.setUint32(20,s.start ?? 0,true); v.setUint32(24,(s.start ?? 0)+(s.loop ?? 0),true); h[28] = s.volume ?? 64; h[31] = s.loop ? 1 : 0;
    v.setUint32(32,s.rate ?? 8363,true); put(h,48,s.name ?? '',27); put(h,76,'SCRS',4);
    return add(h);
  }), blocks = packed.map(add), out = new Uint8Array(at), v = new DataView(out.buffer);
  put(out,0,title,27); out[28] = 0x1a; out[29] = 16;
  [list.length,instruments.length,patterns.length,0,0x1320,2].forEach((n,i) => v.setUint16(32+i*2,n,true));
  put(out,44,'SCRM',4); out[48] = 64; out[49] = speed; out[50] = tempo; out[51] = 0x30; out[53] = 0;
  for (let i = 0; i < 32; i++) out[64+i] = i < channels ? i : 255;
  out.set(list,96);
  [...headers,...blocks].forEach((p,i) => v.setUint16(96+list.length+i*2,p,true));
  for (const [where,b] of chunks) out.set(b,where);
  return out;
}
function join(parts) {
  const out = new Uint8Array(parts.reduce((n,p) => n+p.length,0));
  let at = 0;
  for (const p of parts) { out.set(p,at); at += p.length; }
  return out;
}
