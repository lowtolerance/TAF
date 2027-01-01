import {parseArgs} from 'node:util';
import {openSync,readSync,closeSync,fstatSync,lstatSync,realpathSync} from 'node:fs';
import {join,resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createInvocation} from '../services/host.js';
import {analyzeProject,createCopilot,resolveCopilotSDK,resolveProjectSDK} from '../ai/copilot.js';

const help = [
  'taf copilot [file] [--runtime DIR] [--ask QUESTION] [--diagnostic CODE] [--capture FILE] [--json | --interactive]',
  '            [--ollama MODEL | --llama MODEL] [--lines FIRST-LAST] [--demo]',
  'Reads the named source and optional taf capture --json report locally.',
  'Verify the project runtime at node_modules/@lowtolerance/taf or select its package directory with --runtime.',
  'No project execution or writes. Models require an interactive review.',
  'Try taf copilot --demo or taf copilot --ask "How do I use Button?"'
].join('\n');

function read(path,limit) {
  let fd;
  try {
    if (!lstatSync(path).isFile()) throw Error();
    fd=openSync(path,'r');
    const {size}=fstatSync(fd);
    if (!size || size>limit) throw Error();
    const bytes=Buffer.alloc(size);
    for(let i=0;i<size;) {
      const count=readSync(fd,bytes,i,size-i);
      if (!count) throw Error();
      i+=count;
    }
    const data=new TextDecoder('utf-8',{fatal:true}).decode(bytes);
    if (data.includes('\0')) throw Error();
    return data;
  } catch { throw Error('Expected a regular, bounded UTF-8 file'); }
  finally { if (fd!==undefined) closeSync(fd); }
}

const safe=s=>s.replace(/[^ -~]/gu,ch=>'\\u{'+ch.codePointAt(0).toString(16)+'}');
const report=findings=>findings.length ? findings.flatMap(({title,detail,line,fix})=>[
  [(line?'L'+line+'  ':'')+title,14],[detail,7],
  ...(fix?[['- '+fix.before,12],['+ '+fix.after,10]]:[]),['',7]
]) : [['No matching local rule. Try a TAF symbol, diagnostic or capture.',14]];

function plainKey(k) {
  return k.name==='char' && /^[ -~]$/.test(k.ch) && (!k.text || k.text===k.ch) &&
    !k.ctrl && !k.alt && !k.meta && !k.super && !k.hyper && !k.repeat &&
    k.phase!=='repeat' && k.phase!=='release';
}

// A single input reader owns the whole review. No worker, editor, language
// server, shell or project entry point is started by this command.
export async function runCopilot(ui,{input,range,provider}) {
  const host=createInvocation({tenant:'local',user:'developer',app:'copilot',generation:1,signal:ui.signal});
  try {
    const copilot=createCopilot({identity:host.identity,enabled:!!provider,provider});
    let draft=input.question??'', {findings,review}=copilot.inspect(input,range);
    let mode='findings',page=0,notice='',lastSize='',result,pending;
    function refresh() {
      draft=draft.trim();
      ({findings,review}=copilot.inspect({...input,question:draft},range));
      page=0;result=null;notice='';mode='findings';
    }
    for (;;) {
      const s=ui.screen, cols=s.cols, rows=s.rows, dim=cols+'x'+rows;
      const small=cols<40 || rows<12;
      if (dim!==lastSize) {
        if (mode==='review') { mode='findings';notice='Size changed. Review again.'; }
        lastSize=dim;page=0;
      }
      const reviewing=mode==='review';
      const entries=reviewing ? [
        ['Send only this review to local AI?',14],['Question  '+JSON.stringify(review.question),11],
        ['Context   '+review.summary,7],...review.evidence.map(e=>[e.ref+'  '+JSON.stringify(e.text),15])
      ] : [...(result ? [['Model / '+result.refs.join(', '),11],[result.answer,15],
          ...review.evidence.filter(e=>result.refs.includes(e.ref)).map(e=>[e.ref+'  '+e.text,11]),['',7]]:[]),...report(findings)];
      const lines=[];
      for (const [value,color] of entries) {
        let text=safe(value);
        const width=Math.max(1,cols-2);
        while (text.length>width) {
          const cut=text.lastIndexOf(' ',width);
          const take=cut>0?cut:width;
          lines.push([text.slice(0,take),color]);
          text=text.slice(cut>0?take+1:take);
        }
        lines.push([text,color]);
      }
      const size=Math.max(1,rows-4),last=Math.max(0,Math.ceil(lines.length/size)-1);
      page=Math.min(page,last);
      const put=(y,str,fg,bg=0)=>s.put(0,y,(' '+str).slice(0,cols).padEnd(cols),{fg,bg});
      s.clear();s.hideCursor();
      if (small) put(0,'Resize to 40x12',14);
      else {
        const label=reviewing?'REVIEW':pending?'WAITING':copilot.available?'LOCAL MODEL':'AI OFF';
        put(0,'TAF COPILOT  /  '+label+'   '+(page+1)+'/'+(last+1),15,reviewing?1:4);
        lines.slice(page*size,page*size+size).forEach(([text,color],i)=>put(i+1,text,color));
        put(rows-3,pending?'Waiting for local model...':notice || (reviewing?'Read each page before sending.':'Review only. No files changed.'),14);
        put(rows-2,'> '+safe(draft).slice(3-cols),0,7);
        const keys=reviewing ? (page===last?'Y Send  N Cancel  PgUp Review':'PgDn Next  PgUp Back  N Cancel') :
          pending?'Esc Cancel':'Enter Ask  PgUp/Dn  '+(copilot.available?'F3 AI  ':'')+'Esc Exit';
        put(rows-1,keys,15,4);
      }
      ui.flush();
      const k=await ui.key(pending?60:undefined);
      if (!k || k.phase==='release') continue;
      if (k.name==='escape') {
        if (pending) { pending.abort();pending=null;refresh();notice='Cancelled'; }
        else if (reviewing) { mode='findings';page=0;notice='Cancelled'; }
        else return;
        continue;
      }
      if (k.name==='resize' || k.name==='refresh') {
        if (reviewing) { mode='findings';page=0;notice='Review cancelled'; }
        continue;
      }
      if (small || pending || cols!==ui.cols || rows!==ui.rows) continue;
      if (k.name==='pageup') page=Math.max(0,page-1);
      else if (k.name==='pagedown') page=Math.min(last,page+1);
      else if (reviewing) {
        if (!plainKey(k)) continue;
        if (k.ch.toLowerCase()==='n') { mode='findings';page=0;notice='Cancelled'; }
        else if (k.ch.toLowerCase()==='y' && page===last) {
          const controller=pending=new AbortController();
          mode='findings';page=0;
          copilot.explain(review,{confirm:true,signal:controller.signal}).then(reply=>{
            if (pending!==controller) return;
            if (reply.mode==='generated') { result=reply;notice='Check references against your review.'; }
            else notice='AI unavailable. Local results kept.';
          },()=>{}).finally(()=>{if (pending===controller) pending=null;});
        }
      } else if (k.name==='enter') refresh();
      else if (k.name==='f3' && copilot.available) {
        refresh();mode='review';
      } else if (k.name==='backspace') draft=draft.slice(0,-1);
      else if (plainKey(k) && draft.length<512) draft+=k.ch;
    }
  } finally { host.dispose(); }
}

// Select the nearest enclosing project of the actual file, even when the
// command ran from another package. Only inspect fixed names, never package
// scripts, dependency specifiers or paths supplied inside a project.
function targetSDK(file,{demo,runtime}) {
  if (runtime!==undefined) return resolveCopilotSDK(runtime);
  const self=resolve(fileURLToPath(new URL('../../',import.meta.url)));
  if (demo) return resolveCopilotSDK(self);
  let dir=realpathSync(file ? dirname(resolve(file)) : process.cwd());
  for (let depth=0;depth<32;depth++) {
    if (dir===self) return resolveCopilotSDK(self);
    if (['package.json','taf.json','node_modules'].some(name=>
      lstatSync(join(dir,name),{throwIfNoEntry:false}))) return resolveProjectSDK(dir);
    const parent=dirname(dir);
    if (parent===dir) return resolveCopilotSDK(self); // loose snippet
    dir=parent;
  }
  return resolveProjectSDK(dir);
}

export async function copilotCommand(args) {
  const str={type:'string'},flag={type:'boolean'};
  let parsed;
  try {
    parsed=parseArgs({args,allowPositionals:true,options:{runtime:str,ask:str,diagnostic:str,capture:str,
      lines:str,ollama:str,llama:str,interactive:flag,json:flag,demo:flag,help:{...flag,short:'h'}}});
  } catch { throw Error(help); }
  const {positionals:[file,...rest],values:v}=parsed;
  if (v.help || !args.length) return console.log(help);
  const model=v.ollama??v.llama;
  if (rest.length || (v.json && v.interactive) || (v.demo && (file || v.capture)) ||
      (v.ollama!==undefined && v.llama!==undefined) ||
      (model!==undefined && (!v.interactive || !/^[!-~]{1,256}$/.test(model))) ||
      (v.lines!==undefined && !model) || (v.ask && !/^[ -~]{1,512}$/.test(v.ask)) ||
      (v.diagnostic?.length??0)>65536) throw Error(help);
  const source=v.demo?"import { Buton, useState } from '@lowtolerance/taf';\nexport function Toolbar(){ return <Button label=\"Save\"/>; }":file?read(file,262144):'';
  if (source.length>65536) throw Error('Source exceeds 65,536 characters');
  let capture=v.demo?{capture:{cols:40,rows:14}}:undefined,range;
  if (v.capture!==undefined) {
    try {
      capture=JSON.parse(read(v.capture,4*1024*1024));
      if (!capture || typeof capture!=='object' || Array.isArray(capture)) throw Error();
    } catch { throw Error('Expected a UTF-8 capture JSON object up to 4 MiB'); }
  }
  if (v.lines!==undefined) {
    const m=/^(\d+)-(\d+)$/.exec(v.lines);
    if (!m) throw Error(help);
    range={first:Number(m[1]),last:Number(m[2])};
  }
  const sdk=targetSDK(file,v);
  const input={source,capture,sdk,question:v.ask?.trim()??'',diagnostic:v.diagnostic??''};
  if (!v.interactive) {
    const findings=analyzeProject(input);
    if (v.json) return console.log(JSON.stringify({schema:1,mode:'offline',sdk,findings}));
    console.log('TAF COPILOT  /  AI OFF\n'+report(findings).map(([text])=>safe(text)).join('\n'));
    return;
  }
  if (!process.stdin.isTTY || !process.stdout.isTTY) throw Error('Use an interactive terminal or omit --interactive');
  let provider;
  if (model && sdk.status==='verified') {
    const {ollamaVision,llamaCppVision}=await import('../ai/vision-local.js');
    provider=(v.ollama?ollamaVision:llamaCppVision)({model});
  }
  const {stdioTransport}=await import('../transport/stdio.js');
  const {TerminalSession,Disconnected}=await import('../session/index.js');
  const {runApp}=await import('../runtime/index.js');
  const {makeCaps}=await import('../term/caps.js');
  const terminal=stdioTransport({caps:makeCaps('modern',{color:16})});
  try {
    const session=new TerminalSession(terminal);
    try { await runApp(session,ui=>runCopilot(ui,{input,range,provider})); }
    catch (error) { if (!(error instanceof Disconnected)) throw error; }
    finally { session.close(); }
  } finally { terminal.close(); }
}
