import { advertised, probe as versionQuery } from '../../packages/taf-indexed/negotiation.mjs';
import { randomInt } from 'node:crypto';
import { identity, versionIdentity } from './registry.js';

const DA = '\x1b[c';
const modern = '\x1b[>0q\x1b[16t\x1b[?u\x1b[?1004$p\x1b[?1006$p\x1b[?1016$p\x1b[?2004$p\x1b[?2026$p';
const modes = {1006:'sgrMouse',2004:'bracketedPaste',2026:'synchronizedOutput'};

// Every key TAF relies on, each with a value other than its default.
const frameKeys = [
  ['e=f','r=1','f=100','x=1','y=1'], ['e=f','c=1','X=1','f=24','o=z','s=1','v=1'],
  ['e=c','r=1','c=2','C=1','w=1','h=1','X=1','Y=1','x=1','y=1'], ['e=a','c=2'],
];

// No cursor reports, DSR, visible characters, mode changes, clipboard or audio.
// Multi-query batches end in DA1. A single IDX1 query takes only XTVERSION.
export function probe(initial, graphics, send, finish, {indexed=false,onlyVersion=false,frames=false}={}) {
  const features = {};
  let client = initial, stage, id, live = true;
  const confirmed = new Set();
  function ask(next,query) {
    stage = undefined;
    send(query,() => { stage = next; });
  }
  function consume(seq) {
    if (!stage) return false;
    if (stage === 'version') {
      if (!/^\x1bP>\|[ -~]{1,96}\x1b\\$/.test(seq)) return false;
      if (live) {
        features.indexedGraphics = advertised(seq);
        finish();
      }
      return true;
    }
    let m;
    if ((m = /^\x1b\[=67;84;101;114;109;(\d{1,5});(\d{1,5})c$/.exec(seq))) {
      if (!live) { stage = undefined; return true; }
      if (stage === 'identify') {
        client = identity('syncterm','cterm');
        features.ctermRevision = m[1]+'.'+m[2];
        ask('cterm','\x1b[<0c'+DA);
      } else if (stage === 'cterm') finish();
      return true;
    }
    if ((m = /^\x1b\[\?(\d{1,5}(?:;\d{1,5}){0,40})c$/.exec(seq))) {
      if (!live) { stage = undefined; return true; }
      if (stage !== 'identify') { finish(); return true; }
      const [model,...options] = m[1].split(';').map(Number);
      // In a VT100 reply 4 means a different feature.
      if (model >= 61 && model <= 65) features.sixel = options.includes(4);
      if (client.family === 'classic' || (model < 61 && client.family !== 'modern' && client.id !== 'xterm')) {
        finish();
        return true;
      }
      let batch = indexed ? modern.replace('\x1b[>0q',versionQuery) : modern;
      if (graphics) {
        id = randomInt(1,0x7ffffff0);
        batch += '\x1b_Gi='+id+',s=1,v=1,a=q,t=d,f=24;AAAA\x1b\\';
        // Kitty feature queries transmit nothing. A terminal without them
        // omits e from its reply and keeps complete images.
        if (frames) for (const [i,keys] of frameKeys.entries())
          batch += '\x1b_Ga=q,i='+(id+i+1)+','+keys.join(',')+'\x1b\\';
      }
      ask('modern',batch+DA);
      return true;
    }
    if (stage === 'cterm') {
      if (!(m = /^\x1b\[<0((?:;\d{1,4}){0,32})c$/.exec(seq))) return false;
      if (live) {
        const codes = m[1].split(';').map(Number);
        for (const [i,key] of ['fonts','brightBackground','palette','sixel','selectFont',
          'extendedPalette','mouse','physicalKeys','gamepad'].entries()) features[key] = codes.includes(i+1);
      }
      return true;
    }
    if (stage === 'identify') return false;
    if ((m = /^\x1bP>\|([ -~]{1,96})\x1b\\$/.exec(seq))) {
      if (live) {
        client = versionIdentity(m[1]) ?? client;
        if (indexed) features.indexedGraphics = advertised(seq);
      }
    } else if ((m = /^\x1b\[6;(\d{1,5});(\d{1,5})t$/.exec(seq))) {
      const height = Number(m[1]), width = Number(m[2]);
      if (live && height && width && height <= 512 && width <= 512)
        Object.assign(features,{cellWidth:width,cellHeight:height});
    } else if ((m = /^\x1b\[\?(\d{1,5})u$/.exec(seq))) {
      if (live) features.kittyKeyboardFlags = Number(m[1]);
    } else if ((m = /^\x1b\[\?(1004|1006|1016|2004|2026);([0-4])\$y$/.exec(seq))) {
      if (live && (m[1]==='1004' || m[1]==='1016')) {
        // Only claim modes we can enable and restore to the reported reset state.
        features[m[1]==='1004'?'focusTracking':'pixelMouse'] = m[2]==='2';
      } else if (live) features[modes[m[1]]] = ['1','2','3'].includes(m[2]);
    } else if (id && (m = /^\x1b_Gi=(\d{1,10});([ -~]{1,96})\x1b\\$/.exec(seq)) && m[1] === String(id)) {
      if (live) features.kittyGraphics = m[2] === 'OK';
    } else if (frames && id && (m = /^\x1b_Gi=(\d{1,10})((?:,[a-zA-Z]=\d{1,10}|,[a-zA-Z]=[a-zA-Z]){0,16});([ -~]{1,96})\x1b\\$/.exec(seq)) &&
        frameKeys[m[1]-id-1]) {
      const keys = m[2].split(','), at = m[1]-id-1;
      if (live && m[3] === 'OK' && frameKeys[at].every(k=>keys.includes(k))) confirmed.add(at);
      if (live) features.kittyFrames = confirmed.size === frameKeys.length;
    } else return false;
    return true;
  }
  return {
    consume, start:() => onlyVersion ? ask('version',versionQuery) : ask('identify',DA),
    stop(status) {
      live = false;
      if (status === 'complete') stage = undefined;
      return Object.freeze({client,status,features:Object.freeze(features)});
    },
  };
}

// Latin-1 is a reversible byte mapping. Only retain one possible reply across
// reads. Preserve paste bodies and unrelated CSI, SS3, APC and DCS traffic.
export function filterReplies(consume, output) {
  let tail = '', string, paste = false, timer, grace, attached = false, done = false;
  function clear() { clearTimeout(timer); timer = undefined; }
  function emit(text) { if (text) output(string ? text : Buffer.from(text,'latin1')); }
  function flush() { clear(); const old = tail; tail = ''; emit(old); }
  function arm() {
    if (attached && tail && !timer) timer = setTimeout(() => { clear(); flush(); },100);
  }
  function end() {
    clear();
    clearTimeout(grace);
    done = true;
    flush();
  }
  function write(chunk) {
    if (done) return output(chunk);
    if (tail && string !== (typeof chunk === 'string')) { clear(); flush(); }
    string = typeof chunk === 'string';
    const text = tail + (string ? chunk : Buffer.from(chunk).toString('latin1'));
    tail = '';
    let pos = 0, begin = 0;
    while ((pos = text.indexOf('\x1b',pos)) >= 0) {
      const fragment = text.slice(pos,pos+256);
      const seq = /^(?:\x1b\[[0-?]*[ -/]*[@-~]|\x1b(?:P>\||_G)[ -~]*\x1b\\)/.exec(fragment)?.[0];
      if (seq) {
        if (seq === '\x1b[201~') paste = false;
        else if (seq === '\x1b[200~') paste = true;
        else if (!paste && consume(seq)) {
          emit(text.slice(begin,pos));
          begin = pos + seq.length;
        }
        pos += seq.length;
      } else if (fragment.length < 256 &&
          /^(?:\x1b|\x1b\[[0-?]*[ -/]*|\x1b(?:P>?|_|(?:P>\||_G)[ -~]*\x1b?))$/.test(fragment)) {
        tail = fragment;
        break;
      } else pos++;
      clear();
    }
    emit(text.slice(begin,text.length-tail.length));
    arm();
  }
  return {
    write, flush,
    attach() {
      attached = true;
      grace = setTimeout(end,250);
      arm();
    },
    end,
    reset() { tail = ''; end(); },
  };
}
