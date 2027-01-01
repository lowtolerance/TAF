// A terminal that answers like Relay and keeps the picture it is told to draw.
import {EventEmitter} from 'node:events';
import {inflateSync} from 'node:zlib';
import {makeCaps} from '../src/term/caps.js';
import {Engine} from '../packages/taf-rbi/engine.mjs';

export class RbiClient extends EventEmitter {
  constructor({cols=80,rows=25,answer=true,make=(setup,images)=>new Engine(setup,images),kind='stdio',version='TAF Relay Native IDX1 RBI1'}={}) {
    super();
    Object.assign(this,{kind,cols,rows,answer,make,version,caps:makeCaps('modern',{mouse:'none'}),interactive:true,closed:false,
      text:'',bytes:{text:0,setup:0,frame:0},frames:0,log:[],accept:true});
  }
  reply(s) { queueMicrotask(() => { if (!this.closed) this.emit('data',Buffer.from(s,'latin1')); }); }
  write(chunk) {
    const s = Buffer.from(chunk).toString('latin1');
    this.log.push(s);
    for (const part of s.split(/(\x1b_RBI1;[^\x1b]*\x1b\\)/)) {
      if (!part.startsWith('\x1b_RBI1;')) {
        this.bytes.text += part.length;
        this.text += part;
        if (part.includes('\x1b[2J') && this.session) this.clear();
        if (part.includes('\x1b[>q') || part.includes('\x1b[>0q')) this.reply(`\x1bP>|${this.version}\x1b\\`);
        if (part.includes('\x1b[c')) this.reply('\x1b[?62;4;22c');
        continue;
      }
      const [kind,id,seq,index,more,data] = part.slice(7,-2).split(';');
      this.bytes[kind === 'S' ? 'setup' : 'frame'] += part.length;
      if (kind === 'E') { if (+id === this.session) this.clear(); continue; }
      if (kind === 'V') { this.view = +id === this.session; continue; }
      if (kind === 'T') { this.texts = (this.texts ?? 0)+1; continue; }
      if (+index === 0) this.body = '';
      this.body += data;
      if (+more) continue;
      const bytes = Buffer.from(this.body,'base64').subarray(0,-4);
      if (kind === 'S') {
        if (!this.answer) continue;
        const {setup,images,colorDeltas} = JSON.parse(inflateSync(bytes));
        if (colorDeltas) { let c = 0; setup.colors = colorDeltas.map(d => c += d); }
        this.engine = this.make(setup,images);
        this.size = setup.size;
        this.session = +id;
        this.sequence = 0;
        this.reply(`\x1b_RBI1;A;${id};0\x1b\\`);
      } else {
        if (+id !== this.session || +seq !== this.sequence+1) { this.reply(`\x1b_RBI1;N;${id};${this.sequence ?? 0}\x1b\\`); this.clear(); continue; }
        this.sequence++;
        this.frames++;
        this.picture = this.engine.frame(bytes).picture;
      }
    }
    return this.accept;
  }
  askText() { this.reply(`\x1b_RBI1;T;${this.session}\x1b\\`); }
  clear() { this.session = this.engine = this.picture = undefined; }
  close() { if (!this.closed) { this.closed = true; this.emit('close'); } }
}
export const settle = (ms=5) => new Promise(r => setTimeout(r,ms));
