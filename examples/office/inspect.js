// A read-only inspector shared by Grid selections and Base's loaded rows.
// Keep the numeric trace small. Never hold on to the source records or text.
import { Meter, Sparkline, createElement as h } from '@lowtolerance/taf';
import { BOLD, Screen } from '@lowtolerance/taf/term/screen';
import { CellError } from './formula.js';
import { show } from './workbook.js';

const valueText = n => Number.isSafeInteger(n) ? String(n) : show(n);

export function summarize(values, {title,scope,field = false}) {
  let total = 0, count = 0, errors = 0, n = 0, sum = 0, lost = 0, min = Infinity, max = -Infinity;
  let distinct = field ? new Set() : undefined, trend = [], large = false;
  for (const v of values) {
    total++;
    if (v == null || v === '') continue;
    count++;
    // A truncated string or blob descriptor cannot establish equality.
    if (typeof v === 'object') distinct = undefined;
    else distinct?.add(v);
    if (v instanceof CellError || typeof v === 'number' && !Number.isFinite(v)) { errors++; continue; }
    // SQLite returns integers outside the safe JS range as bigints.
    if (typeof v === 'bigint') { large = true; n++; continue; }
    if (typeof v !== 'number') continue;
    n++;
    const y = v-lost, next = sum+y;
    lost = (next-sum)-y;
    sum = next;
    min = Math.min(min,v);
    max = Math.max(max,v);
    if (n > 2048 || Math.abs(v) > 1e100) trend = undefined;
    else trend?.push(v);
  }
  const lines = [['Blank',total-count],['Numbers',n]];
  if (distinct) lines.push(['Distinct',distinct.size]);
  if (errors) lines.push(['Errors',errors]);
  if (large) lines.push(['Totals','Large integers']);
  else if (n) {
    const valid = Number.isFinite(sum);
    lines.push(['Sum',valid ? valueText(sum) : 'Overflow'],['Average',valid ? valueText(sum/n) : 'Overflow'],
      ['Minimum',valueText(min)],['Maximum',valueText(max)]);
  }
  return {title,scope,total,count,n,sum,lines:lines.map(([k,v]) => [k,String(v)]),
    trend:large || n < 2 ? undefined : trend};
}

export class Inspector {
  constructor(editor) { this.editor = editor; }
  get app() { return this.editor.app; }
  get visible() { return this.enabled && this.fits; }
  tool() { return {label:'Inspect',duringEdit:true,on:this.visible,run:() => this.toggle()}; }
  commands() {
    return [
      {label:this.visible ? 'Hide inspector' : 'Inspect '+(this.editor.kind === 'grid' ? 'selection' : 'field'),
        key:'F3',duringEdit:true,words:'statistics profile summary min max average count',run:() => this.toggle()},
      {label:'Copy summary',duringEdit:true,words:'statistics profile table report',run:() => this.copy()},
    ];
  }
  copy() {
    const s = this.editor.summary();
    if (s.message) return this.app.say(s.message);
    // Headers start with fixed text even if the column name starts with '='.
    const rows = [['Measure',s.title],['Scope',s.scope],['Filled',String(s.count)],...s.lines];
    this.app.copy({kind:'rows',rows,text:rows.map(row => row.join('\t')).join('\n')});
    this.app.say('Copied summary');
  }
  async toggle() {
    if (this.fits) this.enabled = !this.enabled;
    else {
      const s = this.editor.summary();
      if (s.message) this.app.say(s.message);
      else {
        const items = [{label:'Copy summary',copy:true},{label:'Scope',detail:s.scope},
          {label:'Filled',detail:s.count+' / '+s.total},...s.lines.map(([label,detail]) => ({label,detail}))];
        const item = await this.app.pick({title:s.title,items,placeholder:'Find a measure'});
        if (item?.copy) this.copy();
      }
    }
    return true;
  }
  layout(width,height) {
    this.fits = width >= 80 && height >= 16;
    if (!this.visible) return;
    const c = this.app.colors(this.editor.kind), s = this.editor.summary(), w = 32;
    const line = (text,fg = c.soft,style) => h('text',{h:1,fg,overflow:'clip',...style},text);
    const pair = ([label,value]) => h('row',{h:1},line(label,c.soft,{w:9}),line(value,c.head,{grow:1,align:'end'}));
    const action = (id,label,width,fn) => {
      const frame = new Screen(width,1);
      frame.clear({bg:c.code});
      frame.put(1,0,label,{fg:c.accent,bg:c.code,at:BOLD});
      return h('surface',{id,frame,describe:() => label,onPointer:e => { if (e.action === 'click') fn(); }});
    };
    const rows = s.message ? [line(s.message)] : [
      line(s.scope),
      pair(['Filled',s.count+' / '+s.total]),
      s.total > 0 && h(Meter,{accessibleLabel:'Filled entries',value:s.count,max:s.total,fg:c.accent,bg:c.paper}),
      height >= 18 && line(' '),
      ...s.lines.map(pair),
      s.trend && h('row',{h:1},line('Trend',c.soft,{w:8}),h(Sparkline,{values:s.trend,fg:c.accent,bg:c.raised,grow:1})),
    ];
    return {w,view:h('column',{w,h:height,padding:1,bg:c.raised},
      line(s.title ?? 'Inspect',c.accent,{at:BOLD,overflow:'ellipsis'}),rows,h('text',{grow:1},' '),
      h('row',{h:1,justify:'end',gap:1},
        !s.message && action('summary-copy','Copy summary',17,() => this.copy()),
        action('summary-close','F3 close',12,() => { this.enabled = false; })))};
  }
}
