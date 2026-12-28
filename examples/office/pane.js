// Keyboard and mouse editing for a Rich text model on top of laid out lines.
import { BOLD, CODE, ITALIC, STRIKE, lists, verbatim } from './markdown.js';
import { columnOf, hitTest, lineAt, paintFlow, vertical } from './flow.js';

export class Pane {
  constructor(app, rich, layout) {
    Object.assign(this,{app,rich,layout,scroll:0,lines:[],h:1});
  }

  /** Lay out and paint into a rectangle. `active` shows the caret. */
  paint(screen, {x, y, w, h, colors, active, found, current, scrolling = true}) {
    const {rich} = this;
    this.lines = this.layout(w,active ? rich.caret.b : -1,h);
    this.area = {x,y,w,h};
    this.h = h;
    if (scrolling) {
      const line = lineAt(this.lines,rich.caret), last = this.lines.at(-1), bottom = (last?.y ?? 0)+(last?.h ?? 1);
      if (active && line && rich.caret !== this.seen) {
        // Keep the caret in view after it moves, but let the wheel roam.
        const top = line === this.lines[0] ? 0 : line.y;
        this.scroll = Math.max(line.y+line.h-h+Math.min(2,Math.floor(h/4)),Math.min(this.scroll,top-(top ? 1 : 0)));
        this.seen = rich.caret;
      }
      this.scroll = Math.max(0,Math.min(this.scroll,Math.max(0,bottom-h+Math.min(4,h-1))));
    } else this.scroll = 0;
    const cursor = paintFlow(screen,this.lines,{colors,scroll:this.scroll,x,y,h,
      range:active ? rich.range : undefined,caret:active ? rich.caret : undefined,found,current});
    if (!cursor || !active || this.app.reference) return;
    for (let r = 0; r < cursor.h; r++) for (let c = 0; c < Math.min(cursor.w,1); c++) {
      if (cursor.y+r < y || cursor.y+r >= y+h) continue;
      const at = screen.get(cursor.x+c,cursor.y+r);
      if (at.ch === '') continue;
      // Tint the stem of a large letter instead of covering it.
      if (cursor.h > 1) screen.set(cursor.x+c,cursor.y+r,' ',colors.accent,colors.accent);
      else screen.set(cursor.x+c,cursor.y+r,at.ch,colors.onAccent,colors.accent,at.at & ~8);
    }
    return cursor;
  }

  key(key) {
    const {rich} = this, {name,ctrl} = key, {b,o} = rich.caret, extend = key.shift || this.app.marking;
    const step = (to) => { this.goal = undefined; rich.move(to,extend); return true; };
    if (ctrl) {
      const bit = {b:BOLD,t:ITALIC,i:ITALIC,e:CODE,u:STRIKE}[name];
      if (bit && !rich.plain) { rich.toggle(bit); return true; }
      return false;
    }
    const {range} = rich;
    switch (name) {
      case 'left':
        if (range && !extend) return step(range.from);
        return step(o ? {b,o:o-1} : b ? {b:b-1,o:Infinity} : {b,o});
      case 'right':
        if (range && !extend) return step(range.to);
        return step(o < rich.block.chars.length ? {b,o:o+1} : b < rich.blocks.length-1 ? {b:b+1,o:0} : {b,o});
      case 'up': case 'down': case 'pageup': case 'pagedown': {
        const line = lineAt(this.lines,rich.caret);
        this.goal ??= line ? columnOf(line,o) : 0;
        const by = (name.endsWith('up') ? -1 : 1)*(name.startsWith('page') ? Math.max(1,this.h-2) : 1);
        rich.move(vertical(this.lines,rich.caret,by,this.goal),extend);
        return true;
      }
      case 'home': case 'end': {
        const line = lineAt(this.lines,rich.caret);
        return step({b,o:name === 'home' ? line.from : line.soft ? line.to-1 : line.to});
      }
      case 'enter': rich.enter(); break;
      case 'backspace': rich.backspace(); break;
      case 'delete': rich.erase(); break;
      case 'tab':
        if (verbatim.has(rich.block.type)) rich.type('  ');
        else if (!rich.indent(1)) return false;
        break;
      case 'backtab': if (!rich.indent(-1)) return false; break;
      case 'char':
        if (key.alt || typeof key.ch !== 'string') return false;
        rich.type(key.ch);
        break;
      case 'paste': rich.paste(key.text); break;
      default: return false;
    }
    this.goal = undefined;
    return true;
  }

  /** Coordinates share the screen that paint() used. */
  click(x, y, {shift, double} = {}) {
    const {rich,area,lines} = this, hit = hitTest(lines,x-area.x,y-area.y+this.scroll);
    if (!hit) return;
    const {line,caret} = hit;
    if (line.block.type === 'todo' && line.lead && y-area.y+this.scroll === line.y &&
        x-area.x >= line.leadX && x-area.x < line.x) return rich.check(line.b);
    rich.move(caret,shift || this.app.marking);
    this.goal = undefined;
    if (double) rich.selectWord();
  }
  wheel(by) { this.scroll = Math.max(0,this.scroll+by*3); }
}

const styles = [
  ['Body text','p',{}], ['Heading 1','h',{level:1}], ['Heading 2','h',{level:2}], ['Heading 3','h',{level:3}],
  ['Bulleted list','ul',{}], ['Numbered list','ol',{start:1}], ['Checklist','todo',{checked:false}],
  ['Quote','quote',{}], ['Code block','code',{lang:''}],
];
export const styleName = b => b.type === 'h' ? `Heading ${b.level}` : b.type === 'raw' ? 'Markdown' : b.type === 'hr' ? 'Divider' :
  b.lang === 'chart' ? 'Chart' : styles.find(([,type]) => type === b.type)[0];

/** Commands and buttons for whichever text pane has the focus. */
export function textCommands(app, rich) {
  const set = (type, extra) => () => {
    if (rich.block.type === type && rich.block.level === extra.level) return;
    rich.setType(type,extra);
  };
  const link = async () => {
    if (!rich.range) rich.selectWord();
    if (!rich.range) return app.say('Select the words to link first');
    const result = await app.ask({title:'Link',fields:[{id:'url',label:'Address',value:rich.linkHere(),placeholder:'https://  (leave empty to remove)'}],
      check:({url}) => /[\s()<>]/.test(url) ? 'An address cannot contain spaces or brackets' : undefined});
    if (result) rich.link(result.url.trim());
  };
  const replace = async () => {
    const result = await app.ask({title:'Replace all',action:'Replace',fields:[{id:'find',label:'Find'},{id:'with',label:'Replace with'}],
      check:({find}) => find ? undefined : 'Type something to find'});
    if (!result) return;
    const n = rich.replaceAll(result.find,result.with);
    app.say(n ? `Replaced ${n} match${n === 1 ? '' : 'es'}. Ctrl+Z undoes it.` : `“${result.find}” is not in this document`);
  };
  const list = [{label:'Replace all…',words:'find substitute',run:replace}];
  if (rich.plain) return list;
  return [
    ...styles.map(([label,type,extra]) => ({label:`Style: ${label}`,words:'paragraph format',run:set(type,extra)})),
    {label:'Bold',key:'Ctrl+B',run:() => rich.toggle(BOLD)}, {label:'Italic',key:'Ctrl+T',run:() => rich.toggle(ITALIC)},
    {label:'Strikethrough',key:'Ctrl+U',run:() => rich.toggle(STRIKE)}, {label:'Inline code',key:'Ctrl+E',run:() => rich.toggle(CODE)},
    {label:'Link…',key:'Ctrl+L',id:'link',run:link}, {label:'Check or uncheck item',words:'todo task',run:() => { if (!rich.check()) app.say('The caret is not on a checklist item'); }},
    ...list,
  ];
}
export function textTools(app, rich) {
  if (rich.plain) return [{label:'Plain text',dim:true}];
  const classic = app.encoding === 'cp437';
  const on = rich.styles(), {type} = rich.block, set = (kind, extra = {}) => () => rich.setType(kind,extra);
  return [
    {label:styleName(rich.block)+(classic ? ' v' : ' ▾'),hint:'Paragraph style',run:async () => {
      const item = await app.pick({title:'Paragraph style',items:styles.map(([label,kind,extra]) => ({label,kind,extra})),
        selected:styles.findIndex(([,kind,extra]) => kind === type && extra.level === rich.block.level)});
      if (item && !(item.kind === type && item.extra.level === rich.block.level)) rich.setType(item.kind,item.extra);
    }}, {gap:true},
    {label:'B',bold:true,on:on & BOLD,run:() => rich.toggle(BOLD)}, {label:'I',italic:true,on:on & ITALIC,run:() => rich.toggle(ITALIC)},
    {label:'<>',on:on & CODE,run:() => rich.toggle(CODE)}, {label:'Link',on:!!rich.linkHere(),run:() => textCommands(app,rich).find(c => c.id === 'link').run()}, {gap:true},
    {label:'• List',on:type === 'ul',run:set('ul')}, {label:'1. List',on:type === 'ol',run:set('ol',{start:1})}, {label:classic ? '[ ] Tasks' : '□ Tasks',on:type === 'todo',run:set('todo',{checked:false})},
    {label:'Quote',on:type === 'quote',run:set('quote')},
    ...(lists.has(type) ? [{gap:true},{label:'→',run:() => rich.indent(1)},{label:'←',run:() => rich.indent(-1)}] : []),
  ];
}
