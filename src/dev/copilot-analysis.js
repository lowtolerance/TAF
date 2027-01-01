// Read only the framework's packaged catalogs. The app, capture and compiler
// report are data: no path from them is opened and no project code is loaded.
import {catalogFor} from './copilot-sdk.js';
import widgets from './components.json' with {type:'json'};
import {repairHint} from './diagnostics.js';
import {defaultBreakpoints} from '../ui/responsive.js';

const components = new Map(Object.values(widgets).map(widget=>[widget.name,widget]));
export const findingSDK=new WeakMap();

// Only offer an unambiguous edit: insertion, removal, substitution or
// transposition of adjacent letters. Never take an arbitrary tied candidate.
function nearby(name,names) {
  if (name.length<3 || name.length>64) return;
  let hit;
  for (const candidate of names) {
    if (Math.abs(candidate.length-name.length)>1 || candidate===name) continue;
    const [a,b] = name.length>candidate.length ? [name,candidate] : [candidate,name];
    let i=0;
    while (i<b.length && a[i]===b[i]) i++;
    const match = a.length>b.length ? a.slice(i+1)===b.slice(i) :
      a.slice(i+1)===b.slice(i+1) ||
      (a[i]===b[i+1] && b[i]===a[i+1] && a.slice(i+2)===b.slice(i+2));
    if (!match) continue;
    if (hit) return;
    hit=candidate;
  }
  return hit;
}

function imports(lines,add,{modules,locations}) {
  // Conservative import preamble, not a JS parser. Don't suggest edits
  // inside comments, strings, executable code or unfamiliar syntax.
  let comment=false, attempts=0;
  for (const [index,before] of lines.entries()) {
    const text=before.trim();
    if (comment || text.startsWith('/*')) {
      if (text.includes('*/') && !text.endsWith('*/')) break;
      comment=!text.includes('*/');
      continue;
    }
    if (!text || text.startsWith('//')) continue;
    if (index===0 && text.startsWith('#!')) continue;
    if (before.length>512 || !/^[\t -~]+$/.test(before)) break;
    const statement=/^import\s*(type\s+)?\{([\w$,\s]*)\}\s*from\s*(['"])(@lowtolerance\/taf[\w/-]*)\3\s*;?$/.exec(text);
    if (!statement) {
      if (/^import\b[\w$,*{}\s]*['"][\w./@-]+['"]\s*;?$/.test(text) ||
          /^['"]use (strict|client|server)['"];?$/.test(text)) continue;
      break;
    }
    const [,type,list,,path]=statement;
    if (!Object.hasOwn(modules,path)) continue;
    const symbols=modules[path].exports;
    let offset=before.indexOf('{')+1;
    const parts=list.split(',');
    for (const part of parts) {
      const at=offset;
      offset+=part.length+1;
      const named=/^(\s*(?:type\s+)?)([a-zA-Z_$][\w$]*)(?:\s+as\s+[a-zA-Z_$][\w$]*)?\s*$/.exec(part);
      if (!named) continue;
      const name=named[2], line=index+1;
      if (Object.hasOwn(symbols,name)) continue;
      if (++attempts>32) return;
      const elsewhere=locations.get(name)?.[0];
      if (elsewhere) {
        add({title:'Import '+name,detail:'Use '+elsewhere+' for '+name+'. Check this import separately from '+path+'.',line});
        continue;
      }
      // A missing module in a slim installation can be intentional. Do
      // not turn a known but unavailable import into a different function.
      if (catalogFor().locations.has(name)) continue;
      const match=nearby(name,Object.keys(symbols).filter(k=>type || named[1].trim() || symbols[k].category==='value'));
      if (!match) continue;
      const pos=at+named[1].length;
      const after=before.slice(0,pos)+match+before.slice(pos+name.length);
      const collision=list.split(/[\s,]+/).includes(match);
      add({line,title:'Check import of '+match,
        detail:path+' exports '+match+'. Check the local binding and its uses, then run taf build --json.',
        ...(!collision && {fix:{before,after}})});
    }
  }
}

function lookup(question,add,{modules,locations}) {
  // Resolve only known names. A question or a path supplied by the caller
  // must never be copied verbatim into the answer or a suggested command.
  const words=question.match(/[a-zA-Z_$][\w$]*/g)??[];
  const exact=words.find(w=>locations.has(w) && w!=='default' && (/[A-Z]/.test(w) || words.length===1));
  const intrinsic=Object.values(widgets).find(c=>words.includes(c.intrinsic) && locations.has(c.name))?.name;
  const name=exact ?? intrinsic;
  if (!name) {
    const wordsLower=new Set(words.filter(w=>w.length>=3).map(w=>w.toLowerCase()));
    const possible=[...locations.keys()].filter(n=>n!=='default' && wordsLower.has(n.toLowerCase()));
    if (possible.length) add({title:'Check capitalization',detail:'Available spellings include '+possible.slice(0,4).join(', ')+'.'});
    return;
  }
  const paths=locations.get(name);
  const preferred=question.match(/@lowtolerance\/taf[\w/-]*/)?.[0];
  const path=paths.includes(preferred) ? preferred : paths[0];
  const other=[...locations.keys()].filter(n=>n!==name && n.toLowerCase()===name.toLowerCase());
  const component=components.get(name);
  if (component) {
    const props=component.properties;
    const required=Object.keys(props).filter(k=>props[k].required);
    const keys=[...new Set([...words.filter(w=>Object.hasOwn(props,w)),...required,
      ...['onActivate','onChange','label','items','children','accessibleLabel','id'].filter(k=>Object.hasOwn(props,k) && props[k].type!=='never')])];
    const summary=keys.slice(0,4).map(k=>k+(props[k].required?' (required)':'')+
      (props[k].type.length<=24?' '+props[k].type:'')).join(', ');
    add({title:name+' props',detail:'Import '+name+' from '+path+'. '+summary+'. See taf api --component '+name+' --json.'});
  } else {
    const {category,kind}=modules[path].exports[name];
    add({title:name+' API',detail:'Use '+(category==='type'?'import type':'import')+
      ' { '+name+' } from "'+path+'". For the '+kind+' declaration run taf api --module '+path+' --symbol '+name+' --json.'});
  }
  if (other.length) add({title:'Also available',detail:other.map(n=>n+' from '+locations.get(n)[0]).join(', ')+'.'});
}

const count=value=>Number.isSafeInteger(value) && value>0 ? value : 0;
function measurements(report,lines,add) {
  const cap=report?.capture ?? report;
  const debug=report?.error?.debug ?? cap?.debug;
  const frame=debug?.frame;
  const overflows=count(cap?.diagnostics?.overflows) || count(debug?.transport?.overflows);
  if (overflows) add({title:'Input queue overflow',detail:overflows+
    (overflows===1?' overflow. ':' overflows. ')+'Check queueHighWater and slow input handlers. Keep one active key reader.'});
  const life=cap?.lifecycle;
  if (life && (life.reading===true || life.transferring===true || life.settled===false ||
      life.sessionClosed===false || life.transportClosed===false || count(life.newTimers) || count(life.transportListeners)))
    add({title:'Unfinished cleanup',detail:'Release reads, listeners and timers on disconnect. Check assertCleanCapture after teardown.'});
  const misses=count(frame?.misses);
  if (misses || frame?.overBudget===true) add({title:'Frame budget exceeded',
    detail:(misses?misses+(misses===1?' draw':' draws')+' exceeded the budget. ':'')+
      'Compare debug.frame.maxMs with budgetMs. Review draw work separately from transport time.'});
  const deferred=count(cap?.diagnostics?.deferredFlushes) || count(debug?.transport?.deferredFlushes);
  if (deferred) add({title:'Deferred output',detail:deferred+(deferred===1?' flush':' flushes')+
    ' deferred. Compare blockedWrites and queue depth. Browser acknowledgements can cause backpressure.'});
  const dropped=count(debug?.dropped);
  if (dropped) add({title:'Debug history truncated',detail:dropped+(dropped===1?' earlier event':' earlier events')+
    ' expired. Reproduce with fewer inputs and inspect the first differing step.'});
  const cols=count(cap?.cols) || count(frame?.cols);
  const rows=count(cap?.rows) || count(frame?.rows);
  if (cols && cols<=defaultBreakpoints.compact.maxCols) {
    const i=lines.findIndex(line=>{
      const tag=/^\s*(?:return\s+)?<([a-zA-Z]+)\s/.exec(line)?.[1];
      if (!components.has(tag) && !Object.hasOwn(widgets,tag)) return false;
      return Number(/\s(?:minW|w)\s*=\s*\{\s*(\d{1,5})\s*\}/.exec(line)?.[1])>cols;
    });
    add({title:'Compact layout',...(i>=0 && {line:i+1}),
      detail:(i>=0?'Check a fixed width above '+cols+' columns. ':'')+
        'Compare '+cols+(rows?'x'+rows:' columns')+' with 80x25. Check wrapping, focus and clipping with taf capture --profile ansi --size 40x14 --inspect --json.'});
  }
}

export function analyzeProject({source='',diagnostic='',question='',capture,sdk}={}) {
  const result=[];
  const catalog=catalogFor(sdk);
  const add=item=>{
    if (item.fix && sdk!==undefined) findingSDK.set(item,sdk);
    if (result.length<8) result.push(item);
  };
  const lines=typeof source==='string' && source.length<=65536 ? source.split(/\r\n?|\n/) : [];
  if (catalog) imports(lines,add,catalog);
  else add({title:'Unverified TAF runtime',detail:'Check the installed SDK or runtime profile. Import fixes are disabled.'});
  const query=typeof question==='string' ? question.slice(0,1024) : '';
  const text=typeof diagnostic==='string' ? diagnostic.slice(0,65536) : '';
  const codes=new Set([capture?.error?.code,...((text+' '+query).match(/\b(?:TAF|INTENT)_[A-Z0-9_]+\b/g)??[])]);
  for (const code of codes) {
    if (typeof code!=='string') continue;
    const hint=repairHint(code);
    if (!hint) continue;
    const step=capture?.error?.step;
    const at=code==='TAF_REPLAY' && Number.isSafeInteger(step) && step>=0 ? ' at step '+step : '';
    add({title:code+at,detail:hint});
    if (result.length>=8) break;
  }
  if (catalog) lookup(query,add,catalog);
  measurements(capture,lines,add);
  return result;
}
