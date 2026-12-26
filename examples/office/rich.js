// The text editing model shared by Write, Deck slides and speaker notes.
// Blocks are immutable. Every edit replaces the ones it touches, so undo keeps
// references and an untouched block still remembers its original source.
import { CODE, block, linkOf, lists, parse, parseInline, serialize, textOf, verbatim, withLink } from './markdown.js';

const change = (b, patch) => ({...b,...patch,src:undefined});
const splice = (b, at, count, chars = [], marks = []) => change(b,{
  chars:[...b.chars.slice(0,at),...chars,...b.chars.slice(at+count)],
  marks:[...b.marks.slice(0,at),...marks,...b.marks.slice(at+count)],
});
const before = (a, b) => a.b < b.b || (a.b === b.b && a.o < b.o);
const word = ch => ch !== undefined && /[\p{L}\p{N}\p{M}_'’]/u.test(ch);

export class Rich {
  constructor(doc, {plain = false} = {}) {
    this.doc = doc;
    this.plain = plain;
    this.blocks = doc.blocks;
    this.caret = this.anchor = {b:0,o:0};
    this.past = [];
    this.future = [];
    this.pending = undefined;
  }
  get links() { return this.doc.links; }
  get block() { return this.blocks[this.caret.b]; }
  get range() {
    const {anchor:a,caret:c} = this;
    if (a.b === c.b && a.o === c.o) return;
    return before(a,c) ? {from:a,to:c} : {from:c,to:a};
  }

  move(caret, extend = false) {
    const b = Math.max(0,Math.min(this.blocks.length-1,caret.b));
    this.caret = {b, o:Math.max(0,Math.min(this.blocks[b].chars.length,caret.o))};
    if (!extend) this.anchor = this.caret;
    this.pending = undefined;
    this.kind = undefined;
  }

  // `kind` groups a run of typing or deleting into a single undo step.
  commit(blocks, caret, kind) {
    if (!kind || kind !== this.kind) {
      this.past.push({blocks:this.blocks,caret:this.caret,anchor:this.anchor});
      if (this.past.length > 500) this.past.shift();
      this.onStep?.();
    }
    this.future = [];
    this.blocks = blocks.length ? blocks : [block('p')];
    this.caret = this.anchor = caret;
    this.kind = kind;
  }
  travel(from, to) {
    const state = from.pop();
    if (!state) return false;
    to.push({blocks:this.blocks,caret:this.caret,anchor:this.anchor});
    Object.assign(this,state);
    this.kind = this.pending = undefined;
    return true;
  }
  undo() { return this.travel(this.past,this.future); }
  redo() { return this.travel(this.future,this.past); }

  replaceBlock(b, next, caret = this.caret, kind) {
    const blocks = [...this.blocks];
    blocks[b] = next;
    this.commit(blocks,caret,kind);
  }

  cutRange() {
    const {from,to} = this.range, blocks = [...this.blocks], a = blocks[from.b], z = blocks[to.b];
    blocks.splice(from.b,to.b-from.b+1,change(a.type === 'hr' ? block('p') : a,{
      chars:[...a.chars.slice(0,from.o),...z.chars.slice(to.o)],
      marks:[...a.marks.slice(0,from.o),...z.marks.slice(to.o)],
    }));
    return {blocks,caret:from};
  }
  removeSelection() {
    if (!this.range) return false;
    const {blocks,caret} = this.cutRange();
    this.commit(blocks,caret);
    return true;
  }

  markHere() {
    if (this.pending !== undefined) return this.pending;
    const {marks,type} = this.block, {o} = this.caret;
    if (verbatim.has(type)) return 0;
    const left = marks[o-1] ?? (o ? 0 : marks[0] ?? 0);
    // Typing after a link or inline code continues in ordinary text.
    const right = marks[o] ?? 0;
    return (linkOf(left) && linkOf(left) !== linkOf(right)) || (left & CODE && !(right & CODE)) ? 0 : left;
  }

  type(text) {
    const chars = [...text], mark = this.markHere();
    let {blocks,caret} = this.range ? this.cutRange() : {blocks:[...this.blocks],caret:this.caret};
    if (blocks[caret.b].type === 'hr') blocks[caret.b] = block('p');
    blocks[caret.b] = splice(blocks[caret.b],caret.o,0,chars,chars.map(() => mark));
    const next = {b:caret.b,o:caret.o+chars.length};
    this.commit(blocks,next,this.range || /\s/.test(text) ? undefined : 'type');
    if (this.pending !== undefined) this.pending = undefined;
    if (!this.plain) this.autoformat(chars.at(-1));
  }

  // Typed Markdown takes effect at once. Undo restores what was typed.
  autoformat(last) {
    const {b,o} = this.caret, here = this.block;
    if (verbatim.has(here.type)) return;
    const typed = here.chars.slice(0,o).join('');
    if (last === ' ' && (here.type === 'p' || here.type === 'ul')) {
      const task = /^\[([ x]?)\] $/.exec(typed);
      const m = here.type === 'ul' && !task ? null : task ?? /^(#{1,6}|[-*+]|1[.)]|>) $/.exec(typed);
      if (m) {
        const type = task ? 'todo' : {'#':'h','-':'ul','*':'ul','+':'ul','1':'ol','>':'quote'}[m[1][0]];
        const extra = type === 'h' ? {level:m[1].length} : type === 'quote' ? {} :
          {indent:here.indent ?? 0,checked:m[1] === 'x',start:1};
        this.replaceBlock(b,{...splice(here,0,o),type,...extra},{b,o:0});
        return;
      }
    }
    if (here.type === 'p' && here.chars.length === 3 && typed === '---') {
      const blocks = [...this.blocks];
      blocks.splice(b,1,block('hr'),block('p'));
      this.commit(blocks,{b:b+1,o:0});
      return;
    }
    if (!['*','_','~','`',')'].includes(last)) return;
    // Look for a pair that this character just closed.
    const m = /(\*\*|~~|\*|_|`)(?=[^\s*_~`])([^*_~`]*[^\s*_~`])\1$/.exec(typed) ?? /()\[[^\][]+\]\([^()\s]+\)$/.exec(typed);
    if (!m) return;
    const from = [...typed.slice(0,m.index)].length, source = here.chars.slice(from,o);
    const outside = here.chars[from-1];
    if (here.marks.slice(from,o).some(mark => mark & CODE) || (m[1] && outside === m[1][0]) || (m[1] === '_' && word(outside))) return;
    const {chars,marks} = parseInline(source.join(''),this.links);
    if (chars.length === source.length) return;
    const base = here.marks[from];
    this.replaceBlock(b,splice(here,from,o-from,chars,marks.map(mark => mark | base)),{b,o:from+chars.length});
    this.pending = base;
  }

  enter() {
    let {blocks,caret} = this.range ? this.cutRange() : {blocks:[...this.blocks],caret:this.caret};
    const here = blocks[caret.b], {b,o} = caret;
    if (verbatim.has(here.type)) {
      // A blank last line leaves the block.
      if (o === here.chars.length && here.chars.at(-1) === '\n') {
        blocks.splice(b,1,splice(here,o-1,1),block('p'));
        this.commit(blocks,{b:b+1,o:0});
      } else {
        blocks[b] = splice(here,o,0,['\n'],[0]);
        this.commit(blocks,{b,o:o+1});
      }
      return;
    }
    if (!this.plain && here.type === 'p' && /^```\w*$/.test(textOf(here)) && o === here.chars.length) {
      blocks[b] = block('code','',{lang:textOf(here).slice(3)});
      if (b === blocks.length-1) blocks.push(block('p'));
      this.commit(blocks,{b,o:0});
      return;
    }
    if (!here.chars.length && (lists.has(here.type) || here.type === 'quote')) {
      blocks[b] = here.indent ? change(here,{indent:here.indent-1}) : block('p');
      this.commit(blocks,{b,o:0});
      return;
    }
    const type = here.type === 'h' && o ? 'p' : here.type === 'hr' ? 'p' : here.type;
    const next = {type,chars:here.chars.slice(o),marks:here.marks.slice(o)};
    if (lists.has(type)) next.indent = here.indent;
    if (type === 'h') next.level = here.level;
    blocks.splice(b,1,here.type === 'hr' ? here : {...splice(here,o,here.chars.length-o)},next);
    // Enter before a heading opens a plain line above it.
    if (here.type === 'h' && !o) blocks[b] = block('p');
    this.commit(blocks,{b:b+1,o:0});
  }

  backspace() {
    if (this.removeSelection()) return;
    const {b,o} = this.caret, here = this.block;
    if (o) return this.replaceBlock(b,splice(here,o-1,1),{b,o:o-1},'erase');
    if (here.type !== 'p' && !(verbatim.has(here.type) && here.chars.length)) {
      return this.replaceBlock(b,here.indent ? change(here,{indent:here.indent-1}) : {...block('p'),chars:here.chars,marks:here.marks},{b,o:0});
    }
    if (!b) return;
    const above = this.blocks[b-1], blocks = [...this.blocks];
    if (above.type === 'hr') {
      blocks.splice(b-1,1);
      return this.commit(blocks,{b:b-1,o:0});
    }
    const at = above.chars.length;
    if (verbatim.has(above.type) !== verbatim.has(here.type) && here.chars.length && at) return this.move({b:b-1,o:at});
    blocks.splice(b-1,2,at || above.type !== 'p' ? splice(above,at,0,here.chars,here.marks) : {...here,before:undefined});
    this.commit(blocks,{b:b-1,o:at});
  }

  erase() {
    if (this.removeSelection()) return;
    const {b,o} = this.caret, here = this.block;
    if (o < here.chars.length) return this.replaceBlock(b,splice(here,o,1),{b,o},'delete');
    const below = this.blocks[b+1];
    if (!below) return;
    const blocks = [...this.blocks];
    if (below.type === 'hr' || !below.chars.length) blocks.splice(b+1,1);
    else if (here.type === 'hr' || !here.chars.length) blocks.splice(b,1);
    else if (verbatim.has(below.type) !== verbatim.has(here.type)) return;
    else blocks.splice(b,2,splice(here,o,0,below.chars,below.marks));
    this.commit(blocks,{b,o});
  }

  eachSelected(fn) {
    const {from,to} = this.range ?? {from:this.caret,to:this.caret};
    // A selection that ends at the start of a block does not include it.
    const last = to.b > from.b && !to.o ? to.b-1 : to.b;
    return this.blocks.map((b,i) => i < from.b || i > last ? b : fn(b,i,from,to));
  }
  keep(blocks) {
    const {anchor,caret} = this;
    if (blocks.every((b,i) => b === this.blocks[i])) return;
    this.commit(blocks,caret);
    this.anchor = anchor;
  }

  /** Styles shared by the whole selection, or the style of the next character. */
  styles() {
    if (!this.range) return this.markHere();
    let all = 15;
    this.eachSelected((b,i,from,to) => {
      if (!verbatim.has(b.type)) b.marks.slice(i === from.b ? from.o : 0,i === to.b ? to.o : undefined).forEach(m => { all &= m; });
      return b;
    });
    return all;
  }
  toggle(bit) {
    const on = this.styles() & bit;
    if (!this.range) {
      this.pending = this.markHere() ^ bit;
      return;
    }
    this.keep(this.eachSelected((b,i,from,to) => {
      if (verbatim.has(b.type) || b.type === 'hr') return b;
      const start = i === from.b ? from.o : 0, end = i === to.b ? to.o : b.chars.length;
      return change(b,{marks:b.marks.map((m,k) => k < start || k >= end ? m : on ? m & ~bit : m | bit)});
    }));
  }
  /** Link the selection, or the word at the caret. An empty target removes the link. */
  link(target) {
    if (!this.range) this.selectWord();
    if (!this.range) return false;
    let index = 0;
    if (target) {
      index = this.links.indexOf(target);
      if (index < 1) index = this.links.push(target)-1;
    }
    this.keep(this.eachSelected((b,i,from,to) => {
      if (verbatim.has(b.type)) return b;
      const start = i === from.b ? from.o : 0, end = i === to.b ? to.o : b.chars.length;
      return change(b,{marks:b.marks.map((m,k) => k < start || k >= end ? m : withLink(m,index))});
    }));
    return true;
  }
  linkHere() {
    const {o} = this.caret, {marks} = this.block;
    return this.links[linkOf(marks[o] ?? 0) || linkOf(marks[o-1] ?? 0)] ?? '';
  }

  setType(type, extra = {}) {
    if (this.plain) return;
    this.keep(this.eachSelected(b => {
      if (b.type === 'hr') return b;
      const same = b.type === type && b.level === extra.level;
      const next = {type:same ? 'p' : type,chars:b.chars,marks:verbatim.has(type) ? b.chars.map(() => 0) : b.marks,before:b.before};
      if (!same) Object.assign(next,extra);
      if (lists.has(next.type)) next.indent = b.indent ?? 0;
      return next;
    }));
  }
  indent(by) {
    if (!lists.has(this.block.type)) return false;
    this.keep(this.eachSelected((b,i) => {
      if (!lists.has(b.type)) return b;
      const above = this.blocks[i-1], most = lists.has(above?.type) ? (above.indent ?? 0)+1 : 0;
      const indent = Math.max(0,Math.min(most,(b.indent ?? 0)+by));
      return indent === b.indent ? b : change(b,{indent});
    }));
    return true;
  }
  check(index = this.caret.b) {
    const b = this.blocks[index];
    if (b?.type !== 'todo') return false;
    this.replaceBlock(index,change(b,{checked:!b.checked}));
    return true;
  }

  selectWord() {
    const {b,o} = this.caret, {chars} = this.block;
    let from = o, to = o;
    while (word(chars[from-1])) from--;
    while (word(chars[to])) to++;
    if (from === to) return;
    this.anchor = {b,o:from};
    this.caret = {b,o:to};
  }
  selectAll() {
    this.move({b:0,o:0});
    this.move({b:this.blocks.length-1,o:Infinity},true);
  }

  /** Markdown for the selection. */
  copy() {
    if (!this.range) return '';
    const {from,to} = this.range;
    const part = this.blocks.slice(from.b,to.b+1).map((b,i,all) => {
      const start = i ? 0 : from.o, end = i === all.length-1 ? to.o : b.chars.length;
      return !start && end === b.chars.length ? b : {...b,src:undefined,chars:b.chars.slice(start,end),marks:b.marks.slice(start,end)};
    });
    // Part of a single line is just its text, not a new list item or heading.
    if (from.o || (part.length === 1 && to.o < this.blocks[from.b].chars.length)) part[0] = verbatim.has(part[0].type) && part.length > 1 ? part[0] : {...part[0],type:'p',src:undefined};
    // A nested list copied on its own starts at the margin.
    if (part.every(b => lists.has(b.type)) && part[0].indent) {
      const base = Math.min(...part.map(b => b.indent ?? 0));
      part.forEach((b,i) => { part[i] = {...b,indent:(b.indent ?? 0)-base,src:undefined}; });
    }
    return serialize({blocks:part,links:this.links,final:false},{plain:this.plain});
  }
  paste(text) {
    const clean = text.replace(/\r\n?/g,'\n').replace(/\t/g,'    ').replace(/[\x00-\x09\x0b-\x1f\x7f-\x9f\ud800-\udfff]/gu,'');
    if (!clean) return;
    let {blocks,caret} = this.range ? this.cutRange() : {blocks:[...this.blocks],caret:this.caret};
    const {b,o} = caret, here = blocks[b];
    if (verbatim.has(here.type)) {
      const chars = [...clean];
      blocks[b] = splice(here,o,0,chars,chars.map(() => 0));
      return this.commit(blocks,{b,o:o+chars.length});
    }
    const {blocks:added} = parse(clean,{links:this.links,plain:this.plain});
    if (added.length === 1 && added[0].type === 'p') {
      blocks[b] = splice(here.type === 'hr' ? block('p') : here,o,0,added[0].chars,added[0].marks);
      return this.commit(blocks,{b,o:o+added[0].chars.length});
    }
    const fresh = added.map(item => ({...item,src:undefined,before:undefined}));
    const head = splice(here,o,here.chars.length-o), tail = {...block('p'),chars:here.chars.slice(o),marks:here.marks.slice(o)};
    const parts = [...(head.chars.length ? [head] : []),...fresh,...(tail.chars.length ? [tail] : [])];
    blocks.splice(b,1,...parts);
    const end = b+(head.chars.length ? 1 : 0)+fresh.length-1;
    this.commit(blocks,{b:end,o:blocks[end].chars.length});
  }

  find(query) {
    const needle = [...query.toLowerCase()], found = [];
    if (!needle.length) return found;
    this.blocks.forEach((item,b) => {
      const chars = item.chars.map(ch => ch.toLowerCase());
      for (let o = 0; o+needle.length <= chars.length; o++) {
        if (!needle.every((ch,k) => chars[o+k] === ch)) continue;
        found.push({b,o,n:needle.length});
        o += needle.length-1;
      }
    });
    return found;
  }
  replaceAll(query, text) {
    const found = this.find(query), blocks = [...this.blocks], chars = [...text];
    for (const {b,o,n} of found.reverse()) blocks[b] = splice(blocks[b],o,n,chars,chars.map(() => blocks[b].marks[o]));
    if (found.length) {
      const {b,o} = this.caret;
      this.commit(blocks,{b,o:Math.min(o,blocks[b].chars.length)});
    }
    return found.length;
  }
}
