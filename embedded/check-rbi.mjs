// Compare the C sender with the reference RBI encoder and draw its packets with
// the reference engine. Needs a checkout of github.com/lowtolerance/RBI next to
// this one, or TAF_RBI_ROOT. Set TAF_RELAY_ROOT to a Relay experimental/rbi
// checkout to draw every frame with Relay's bounded client as well.
import assert from 'node:assert/strict';
import {execFileSync,spawn} from 'node:child_process';
import {existsSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {connect} from 'node:net';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import vm from 'node:vm';
import {crc32,deflateSync,inflateRawSync,inflateSync} from 'node:zlib';
import {current,limits,setup} from './rbi.mjs';

const root=fileURLToPath(new URL('../',import.meta.url));
const rbiRoot=resolve(process.env.TAF_RBI_ROOT ?? join(root,'../RBI'));
if (!existsSync(join(rbiRoot,'encoder.mjs'))) {
  console.error('Clone https://github.com/lowtolerance/RBI next to this checkout or set TAF_RBI_ROOT.');
  process.exit(1);
}
const load=name=>import(pathToFileURL(join(rbiRoot,name)));
const [{Encoder},{Engine},{lookup}]=await Promise.all(['encoder.mjs','engine.mjs','wire.mjs'].map(load));
const relayRoot=process.env.TAF_RELAY_ROOT && resolve(process.env.TAF_RELAY_ROOT);

// Relay's checked-in engine with the same limits its QuickJS host applies.
function relay() {
  if (!relayRoot) return;
  const context=vm.createContext({});
  context.inflateRaw=(b,d)=>{
    const out=inflateRawSync(Buffer.from(b),d.byteLength?{dictionary:Buffer.from(d)}:{});
    return out.buffer.slice(out.byteOffset,out.byteOffset+out.length);
  };
  vm.runInContext(readFileSync(join(relayRoot,'rbi/engine.js'),'utf8'),context);
  const convert=vm.runInContext('b=>Uint8Array.from(b).buffer',context);
  context.rbiInit(JSON.stringify({setup,images:[]}));
  return packet=>Buffer.from(context.rbiFrame(convert([...packet])));
}

// Independent unpacking: framing, chunk sizes and checksum.
function messages(wire) {
  const out=[];
  let text=Buffer.from(wire).toString('latin1'), open;
  while (text) {
    const done=text.match(/^\x1b_RBI1;E;(\d+)\x1b\\/);
    if (done) {
      open=undefined;
      out.push({kind:'E',session:+done[1]});
      text=text.slice(done[0].length);
      continue;
    }
    const m=text.match(/^\x1b_(RBI1;([SF]);(\d+);(\d+);)(\d+);([01]);([A-Za-z0-9+/=]*)\x1b\\/);
    assert(m,'Unexpected bytes '+JSON.stringify(text.slice(0,40)));
    text=text.slice(m[0].length);
    open??={prefix:m[1],kind:m[2],session:+m[3],sequence:+m[4],parts:0,data:''};
    assert.equal(m[1],open.prefix);
    assert.equal(+m[5],open.parts++);
    if (+m[6]) assert.equal(m[7].length,4096);
    else assert(m[7].length<=4096);
    open.data+=m[7];
    if (+m[6]) continue;
    const all=Buffer.from(open.data,'base64'), body=all.subarray(0,-4);
    assert.equal(all.readUInt32LE(body.length),crc32(body,crc32(open.prefix)));
    out.push({...open,body});
    open=undefined;
  }
  return out;
}

const cwd=fileURLToPath(new URL('esp32s3/',import.meta.url));
const dir=mkdtempSync(join(tmpdir(),'taf-rbi-'));
const win=process.platform==='win32', cc=process.env.CC || (win?'gcc':'cc');
function compile(name,sources) {
  const binary=join(dir,name+(win?'.exe':''));
  execFileSync(cc,['-std=gnu11','-O2','-Wall','-Wextra','-Werror','-Imain',...sources,'native/'+name+'.c','-o',binary,
    ...(win?['-lws2_32']:[])],{cwd,stdio:'inherit'});
  return binary;
}
const plainBytes=s=>[...Buffer.from(s,'latin1')].join(' ');
const ID='\x1bP>|TAF Relay Native IDX1 RBI1\x1b\\';
const live=s=>['open 0','feed 1 '+plainBytes(ID),'feed 2 '+plainBytes(`\x1b_RBI1;A;${s??1};0\x1b\\`)];
const CLOSED=0,PROBE=1,SETUP=2,LIVE=3,TEXT=4;

let demo;
try {
  assert(current(),'Stale RBI profile. Run node embedded/rbi.mjs.');
  const harness=compile('rbi_test',['main/taf_rbi.c']);
  function run(lines) {
    const out=execFileSync(harness,{input:lines.join('\n')+'\n',maxBuffer:1<<28});
    const results=[];
    for (let i=0;i<out.length;) {
      const end=out.indexOf(10,i);
      const [state,fresh,ok,size,keys]=out.subarray(i,end).toString().split(' ');
      i=end+1+Number(size);
      results.push({state:+state,fresh:+fresh,ok:+ok,keys:keys.slice(1),wire:out.subarray(end+1,i)});
    }
    assert.equal(results.length,lines.length);
    return results;
  }

  // 1. Session: negotiation, keys, recovery and the text fallback.
  let [probe,hello,ready]=run(live());
  assert.equal(probe.wire.toString(),'\x1b[>q');
  const [first]=messages(hello.wire);
  assert.deepEqual([first.kind,first.session,first.sequence],['S',1,0]);
  assert.deepEqual(JSON.parse(inflateSync(first.body)),{setup,images:[]});
  assert.deepEqual([probe.state,hello.state,ready.state],[PROBE,SETUP,LIVE]);
  for (const s of ['RBI10','RBI','X-RBI1','IDX1'])
    assert.equal(run(['open 0','feed 1 '+plainBytes(`\x1bP>|Other ${s}\x1b\\`)])[1].state,TEXT,s);
  assert.deepEqual(run(['open 4294967000','tick 4294967200','tick 1300']).map(r=>r.state),[PROBE,PROBE,TEXT]);
  // A reply split into single bytes, with keys on either side of it.
  const split=run(['open 0',...[...Buffer.from('\x1b[A'+ID+'\r\n\t\x1b[Z\x1bOB','latin1')].map((b,i)=>`feed ${i} ${b}`),'feed 99 27','tick 120','tick 160']);
  assert.equal(split.map(r=>r.keys).join(''),'0467'+'1'+'5');
  assert.equal(split.at(-1).state,SETUP);
  const nack=s=>'feed 9 '+plainBytes(`\x1b_RBI1;N;${s};0\x1b\\`);
  const lost=run([...live(),nack(7),nack(1),nack(2),nack(3),nack(4)]).slice(3);
  assert.deepEqual(lost.map(r=>r.state),[LIVE,SETUP,SETUP,SETUP,TEXT]);
  assert.deepEqual(lost.slice(1).map(r=>{ const [m]=messages(r.wire); return [m.kind,m.session]; }),[['S',2],['S',3],['S',4],['E',4]]);
  assert.equal(run(['open 0','feed 1 '+plainBytes(ID),'tick 6000'])[2].state,TEXT);
  assert.equal(run([...live(),'break 1','begin 16','commit'])[5].state,CLOSED);
  assert.deepEqual(messages(run([...live(),'close'])[3].wire),[{kind:'E',session:1}]);
  // Bad arguments never reach the client as a frame it would accept.
  for (const bad of ['tiles 255 2','bank 200 0 57','palette 0 13','cells 0 60 0 5 1','looks 2 0 0 1 1 0','map 0 0 10 9 0 0 0',
    'map 0 0 0 241 0 0 0','map 0 0 0 9 0 0 2','fill 0 9 13','glow 5 5 0 0 9','line 9000 0 0 0 0 1 255',
    ...[Array(25).fill('rect 0 0 1 1 0 255').join('\n')]]) {
    const r=run([...live(),'begin 16',...bad.split('\n'),'commit']);
    assert.deepEqual([r.at(-1).ok,r.at(-1).state],[0,TEXT],bad);
    assert(r.at(-1).wire.toString().endsWith('\x1b_RBI1;E;1\x1b\\'));
  }

  // 2. Random scenes. Packets must equal the reference encoder's, byte for byte,
  // before compression. Then both engines must produce the same picture and sound.
  let seed=7;
  const roll=n=>(seed=seed*48271%2147483647)%n, pick=a=>a[roll(a.length)];
  const list=(n,f)=>Array.from({length:n},(_,i)=>f(i));
  const op=(name,...v)=>[lookup.get(name),...v];
  const alpha=a=>Math.round(a/255*8192);
  const FRAMES=600;
  const script=[...live()], expected=[], encoder=new Encoder({depth:2});
  const sprites=list(setup.sprites,()=>[0,9999,0,0]), heard=list(4,()=>[0,0,0]), voices=list(4,()=>[0,0,0]);
  let scene=[];
  const make=()=>{
    const y0=roll(241),y1=y0+roll(241-y0),rgb=roll(0x1000000),x=roll(400)-40,y=roll(320)-40,a=roll(256);
    return pick([
      ()=>{ const v=[0,roll(4)*4,y0,y1,roll(2048),roll(1024)], p=pick([0,0x1111,0x1010]); return [`map ${v.join(' ')} ${p}`,op('tiles',...v,0,p)]; },
      ()=>{ const v=[0,32,y0,y1],n=roll(17); return [`show ${v.join(' ')} ${n}`,op('sprites',...v,1,n,0)]; },
      ()=>{ const c=roll(13); return [`fill ${y0} ${y1} ${c}`,op('fill',y0,y1,c)]; },
      ()=>{ const v=[x,y,roll(90),roll(90),rgb]; return [`rect ${v.join(' ')} ${a}`,op('rect',...v,alpha(a))]; },
      ()=>{ const v=[x,y,roll(40),rgb]; return [`disc ${v.join(' ')} ${a}`,op('disc',...v,alpha(a))]; },
      ()=>{ const v=[x,y,1+roll(40),rgb]; return [`glow ${v.join(' ')} ${a}`,op('glow',...v,alpha(a))]; },
      ()=>{ const v=[x,y,roll(400)-40,roll(320)-40,rgb,1+roll(5)]; return [`line ${v.join(' ')} ${a}`,op('line',...v,alpha(a))]; },
    ])();
  };
  for (let t=0;t<FRAMES;t++) {
    const ms=roll(40), group=[];
    script.push('begin '+ms);
    for (let i=t?roll(3):6;i--;) {
      const kind=t?roll(5):i%5;
      if (kind===0) {
        const at=t?roll(240):0, n=t?1+roll(16):256, planes=list(n*16,()=>roll(256));
        script.push(`tiles ${at} ${n} ${planes.join(' ')}`);
        group.push({k:'tiles',at,data:list(n,i=>Uint8Array.from({length:64},(_,p)=>
          (planes[i*16+(p>>3)]>>(7-p%8)&1)|(planes[i*16+8+(p>>3)]>>(7-p%8)&1)<<1))});
      } else if (kind===1) {
        const v=t?[roll(200),roll(200),roll(56)+1]:[0,0,256];
        script.push('bank '+v.join(' '));
        group.push({k:'bank',at:v[0],slot:v[1],n:v[2]});
      } else if (kind===2) {
        const at=roll(t?60:1), data=list(t?4:64,()=>roll(13));
        script.push(`palette ${at} ${data.join(' ')}`);
        group.push({k:'palette',at,data});
      } else {
        const page=roll(2),x=roll(60),y=roll(30),w=1+roll(64-x),h=1+roll(32-y),look=roll(16);
        const data=kind===3?list(w*h,()=>roll(256)):Array(w*h).fill(look);
        script.push(kind===3?`cells ${page} ${x} ${y} ${w} ${h} ${data.join(' ')}`:`looks ${page} ${x} ${y} ${w} ${h} ${look}`);
        group.push({k:kind===3?'cells':'attrs',page,x,y,w,h,data});
      }
    }
    const moves=[];
    for (let i=0;i<setup.sprites;i++) {
      if (roll(3)) continue;
      const next=[roll(340)-10,roll(260)-10,roll(5)?sprites[i][2]:roll(256),roll(5)?sprites[i][3]:roll(4)|roll(8)<<4];
      const d=next.map((v,j)=>v-sprites[i][j]);
      if (d.some(Boolean)) moves.push([i,d]);
      sprites[i]=next;
      script.push(`sprite ${i} ${next.join(' ')}`);
    }
    if (moves.length) group.push({k:'sprites',data:moves});
    // Keep, move, drop, insert and swap operations between frames.
    scene=scene.flatMap(o=>roll(12)?[roll(4)?o:make()]:[]);
    while (roll(3) && scene.length<24) scene.splice(roll(scene.length+1),0,make());
    if (scene.length>1 && !roll(6)) scene.push(scene.shift());
    script.push(...scene.map(o=>o[0]));
    if (!roll(3)) {
      const v=roll(4),wave=roll(2),hz=roll(5)?50+roll(3000):0,volume=roll(16);
      script.push(`tone ${v} ${wave} ${hz} ${volume}`);
      voices[v]=[hz?Math.round(limits.clock*1000/(hz*limits.wave)):0,hz?volume:0,wave];
    }
    const events=voices.flatMap((v,i)=>v.flatMap((n,f)=>n===heard[i][f]?[]:[[0,i,f,n]]));
    voices.forEach((v,i)=>heard[i]=v);
    script.push('commit');
    expected.push(encoder.frame({groups:[group],list:scene.map(o=>o[1]),sound:{total:ms*limits.clock,events}}));
  }
  // A long frame starts leaving before commit. Join everything since begin.
  const results=[];
  let sent=[];
  run(script).slice(3).forEach((r,i)=>{
    sent.push(r.wire);
    if (script[i+3]!=='commit') return;
    results.push({...r,wire:Buffer.concat(sent)});
    sent=[];
  });
  assert.equal(results.length,FRAMES);
  const ours=new Engine(setup), theirs=new Engine(setup), client=relay();
  let largest=0, past=Buffer.alloc(0), heardSound=false;
  results.forEach((r,t)=>{
    assert(r.ok,'frame '+t);
    const [m]=messages(r.wire);
    assert.deepEqual([m.kind,m.session,m.sequence],['F',1,t+1]);
    largest=Math.max(largest,m.parts);
    const reference=expected[t], raw=reference[0]?inflateRawSync(reference.subarray(1),past.length?{dictionary:past}:{}):reference.subarray(1);
    past=Buffer.concat([past,raw]).subarray(-32768);
    assert.equal(m.body[0],0);
    assert(m.body.subarray(1).equals(raw),'packet '+t);
    const a=ours.frame(m.body), b=theirs.frame(reference);
    assert(Buffer.from(a.picture.buffer).equals(Buffer.from(b.picture.buffer)),'picture '+t);
    assert.deepEqual(a.samples,b.samples);
    heardSound||=a.samples.some(Boolean);
    const c=client?.(m.body);
    if (c) {
      assert(c.subarray(0,a.picture.byteLength).equals(Buffer.from(a.picture.buffer)),'Relay picture '+t);
      assert(c.subarray(a.picture.byteLength).equals(Buffer.from(a.samples.buffer)),'Relay sound '+t);
    }
  });
  assert(largest>1 && heardSound);
  console.log(`${FRAMES} random frames match the reference encoder and engine${client?" and Relay's client":''}.`);

  // 3. The TCP pedalboard, first as an RBI client and then as a plain terminal.
  const binary=compile('rbi_demo',['main/taf_rbi.c','main/taf_ansi.c','main/rbi_serve.c','main/taf_native.c','main/pedalboard.c','main/pedal_scene.c']);
  demo=spawn(binary,['0'],{stdio:['ignore','pipe','inherit']});
  const port=await new Promise((ok,no)=>{
    demo.once('error',no);
    demo.stdout.once('data',d=>ok(+/port (\d+)/.exec(d)[1]));
  });
  const engine=new Engine(setup), draw=relay(), sizes=[], shots={};
  let setupSize, restarts=0;
  await new Promise((done,fail)=>{
    const socket=connect(port,'127.0.0.1');
    let buffer=Buffer.alloc(0);
    socket.setTimeout(10000,()=>fail(Error('Demo stalled')));
    socket.on('error',fail).on('data',d=>{
      try {
        buffer=Buffer.concat([buffer,d]);
        for (let end;(end=buffer.indexOf('\x1b\\'))>=0 || buffer.includes('\x1b[>q');) {
          if (buffer.includes('\x1b[>q')) {
            buffer=buffer.subarray(4);
            socket.write(ID,'latin1');
            continue;
          }
          // Gather chunks until the message is complete.
          let stop=0, last=false;
          while (!last) {
            const next=buffer.indexOf('\x1b\\',stop);
            if (next<0) return;
            last=buffer.subarray(stop,next).toString('latin1').split(';')[5]==='0';
            stop=next+2;
          }
          const [m]=messages(buffer.subarray(0,stop));
          buffer=buffer.subarray(stop);
          if (m.kind==='S') {
            restarts++;
            setupSize=stop;
            socket.write(`\x1b_RBI1;A;${m.session};0\x1b\\`,'latin1');
            continue;
          }
          const {picture}=engine.frame(m.body);
          draw?.(m.body);
          sizes.push([m.body.length,stop]);
          const n=sizes.length;
          if (n===60) { shots.start=picture.slice(); socket.write('\x1b[A\x1b[A\r\x1b[C\x1b[C'); } // Boost on, 80%
          if (n===180) { shots.boost=picture.slice(); socket.write('\x7f'); }
          if (n===240) { shots.paused=picture.slice(); socket.end(); done(); return; }
        }
      } catch (e) { fail(e); }
    });
  });
  assert.equal(restarts,1);
  assert(Buffer.compare(Buffer.from(shots.start.buffer),Buffer.from(shots.boost.buffer)));
  const steady=sizes.slice(1).map(s=>s[0]).sort((a,b)=>a-b), wire=sizes.slice(1).reduce((n,s)=>n+s[1],0)/(sizes.length-1);
  console.log(`Pedal scene: setup ${setupSize} B, first frame ${sizes[0][1]} B, then ${steady[steady.length>>1]} B median per packet and ${Math.round(wire)} B average with framing.`);
  if (process.env.TAF_RBI_SHOTS) for (const [name,p] of Object.entries(shots)) writeFileSync(join(process.env.TAF_RBI_SHOTS,name+'.png'),png(p));

  const seen=await new Promise((done,fail)=>{
    const socket=connect(port,'127.0.0.1');
    let text='', pressed=false;
    socket.setTimeout(10000,()=>fail(Error('Text fallback stalled')));
    socket.on('error',fail).on('data',d=>{
      text+=d;
      if (!pressed && text.includes('Enter toggle')) { pressed=true; socket.write('\x1b[A'); }
      else if (pressed && /Boost/.test(text.slice(text.indexOf('Enter toggle')+12))) { socket.end(); done(text); }
    });
  });
  assert(seen.includes('PEDALBOARD') && !seen.includes('RBI1'));
  console.log('A terminal without RBI1 gets the text pedalboard with the same controls.');
} finally {
  demo?.kill();
  rmSync(dir,{recursive:true,force:true,maxRetries:5,retryDelay:100});
}

function png(pixels) {
  const [w,h]=setup.size, rows=Buffer.alloc(h*(w*3+1));
  for (let y=0;y<h;y++) for (let x=0;x<w;x++) rows.writeUIntBE(pixels[y*w+x]&0xffffff,y*(w*3+1)+1+x*3,3);
  const chunk=(type,data)=>{
    const body=Buffer.concat([Buffer.from(type),data]), out=Buffer.alloc(body.length+8);
    out.writeUInt32BE(data.length);
    body.copy(out,4);
    out.writeUInt32BE(crc32(body),body.length+4);
    return out;
  };
  const head=Buffer.alloc(13);
  head.writeUInt32BE(w);
  head.writeUInt32BE(h,4);
  head.set([8,2],8);
  return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',head),chunk('IDAT',deflateSync(rows)),chunk('IEND',Buffer.alloc(0))]);
}
