// Lookout. Synthetic harbor records and a real pair of A7 application frames.
// Input paths are accepted only from the local operator on the command line.
import {pathToFileURL} from 'node:url';
import {createInvocation} from '@lowtolerance/taf/host';
import {createVision} from '@lowtolerance/taf/ai/vision';
import {VisionPanel} from '@lowtolerance/taf/ai/vision-ui';
import {Screen} from '@lowtolerance/taf/term/screen';
import {createElement as h,createView,run} from '@lowtolerance/taf/ui';
import {createDemo as lastLight} from '../ai-world/app.js';

const bulletin = [
  '# Breakwater / evening log',
  'Wind northeast. Visibility 200 yards.',
  'The main lamp failed at sunset.',
  'Repairs begin at first light.',
  'The radio room has spare batteries.',
  'Use channel 8 for the night ferry.',
  'Cargo boats dock at the west pier.',
  'Passengers wait inside the old market.',
  'Keep the rescue slip clear.',
  'The relief ferry leaves Pier 3 at 21:40.'
].join('\n');

// A small original dusk scene. The panel derives the ANSI preview from
// pixels using the same path as a host-supplied attachment.
export function beacon() {
  const width=288,height=128,rgba=new Uint8Array(width*height*4);
  const rect=(x,y,w,h,r,g,b)=>{
    for (let j=y;j<y+h;j++) for (let i=x;i<x+w;i++)
      rgba.set([r,g,b,255],4*(j*width+i));
  };
  rect(0,0,width,height,0,0,145);
  rect(0,32,width,32,163,12,151);
  rect(0,48,width,16,255,86,75);
  rect(0,64,width,16,250,190,81);
  rect(0,80,width,48,0,90,155);
  rect(40,16,16,32,255,255,215);
  rect(32,23,32,18,255,255,185);
  for (let j=0;j<3;j++) {
    rect(0,80+16*j,64+32*j,16,1,1,28);
    rect(172-12*j,80+16*j,72+18*j,16,1,1,28);
    rect(104+12*j,80+16*j,32-6*j,8,255,174,90);
  }
  rect(192,16,24,64,250,250,230);
  rect(184,16,40,16,19,16,45);
  rect(192,0,24,16,187,5,36);
  rect(192,16,24,16,255,255,85);
  rect(192,48,24,16,187,5,36);
  rect(200,64,8,16,32,18,65);
  for (let x=80;x<184;x++) {
    const half=4+Math.floor((184-x)*.16);
    rect(x,24-half,1,2*half,255,251,145);
  }
  return {width,height,rgba};
}

export async function radio() {
  const demo=lastLight();
  const view=createView();
  const screen=new Screen(40,14);
  try {
    const draw=()=>{
      screen.clear();
      view.draw(screen,demo.render(screen));
      return screen.snapshot();
    };
    const previous=draw();
    for (const ch of ['t','j','a']) await demo.onKey({key:{name:'char',ch}},{cols:40,rows:14});
    return {kind:'screen',frame:draw(),previous,region:{x:0,y:0,width:40,height:11},
      redact:[{x:1,y:3,width:3,height:1},{x:16,y:6,width:3,height:1}]};
  } finally {
    view.dispose();
    demo.dispose();
  }
}

export async function* scripted(messages) {
  const {kind,evidence}=JSON.parse(messages.at(-1).content);
  if (kind==='image') yield JSON.stringify({answer:'A lighthouse shines across the bay at dusk.',refs:['IMG']});
  else yield JSON.stringify({answer:'Check this line. '+evidence[0].text,refs:[evidence[0].ref]});
}

export async function createDemo({provider,extra=[]}={}) {
  const sample=await radio();
  const items=[...extra,
    {label:'Beacon at dusk / image',read:()=>({kind:'image',image:beacon()})},
    {label:'Evening log / document',read:()=>({kind:'document',text:bulletin})},
    {label:'Last Light / screen changes',read:()=>sample}
  ];
  const host=createInvocation({tenant:'demo',app:'lookout',user:'keeper',generation:1});
  const session=createVision({identity:host.identity,enabled:!!provider,provider});
  const mode=provider===scripted ? 'SCRIPTED' : provider ? 'LOCAL MODEL' : 'AI OFF';
  return {
    render:()=>h('column',{},
      h('text',{h:1,fg:11},' LOOKOUT    '+mode+'    F10 Exit'),
      h('layer',{grow:1},h(VisionPanel,{session,items}))),
    dispose:host.dispose
  };
}

async function load(path,kind) {
  const {open}=await import('node:fs/promises');
  const limit=kind==='--pdf' ? 8*1024*1024 : kind==='--doc' ? 4*65536 : 5*1024*1024;
  const file=await open(path,'r');
  let bytes;
  try {
    const info=await file.stat();
    if (!info.isFile() || !info.size || info.size>limit) throw Error('Expected a bounded regular file');
    bytes=Buffer.alloc(info.size);
    let offset=0;
    while (offset<bytes.length) {
      const {bytesRead}=await file.read(bytes,offset,bytes.length-offset);
      if (!bytesRead) throw Error('Incomplete input');
      offset+=bytesRead;
    }
  } finally { await file.close(); }
  if (kind==='--doc') return {kind:'document',text:new TextDecoder('utf-8',{fatal:true}).decode(bytes)};
  if (kind==='--png') return {kind:'image',image:bytes};
  const {extractPDF,readImageText}=await import('@lowtolerance/taf/ai/vision-extract');
  if (kind==='--pdf') return {kind:'document',text:await extractPDF(bytes)};
  return {kind:'image',image:bytes,text:await readImageText(bytes)};
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  const args=process.argv.slice(2);
  const extra=[];
  let provider;
  while (args.length) {
    const arg=args.shift();
    if (arg==='--scripted' && !provider) { provider=scripted; continue; }
    const value=args.shift();
    if (!value || value.startsWith('--')) throw Error('Expected a file or installed model name');
    if (['--doc','--png','--ocr','--pdf'].includes(arg) && extra.length<8) {
      const source=await load(value,arg);
      extra.push({label:'Attachment '+(extra.length+1)+' / '+arg.slice(2),read:()=>source});
    } else if (!provider && (arg==='--ollama' || arg==='--llama')) {
      const {ollamaVision,llamaCppVision}=await import('@lowtolerance/taf/ai/vision-local');
      provider=(arg==='--ollama' ? ollamaVision : llamaCppVision)({model:value});
    } else throw Error('Unknown option or too many sources or providers');
  }
  const demo=await createDemo({provider,extra});
  try { await run(demo.render,{onKey:({key},{exit})=>{ if (key.name==='f10') exit(); }}); }
  finally { demo.dispose(); }
}
