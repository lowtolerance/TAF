import { hex, BOLD, ITALIC } from '../term/screen.js';
import { truncate, strWidth, charWidth } from '../term/width.js';
import { createElement as h } from '../ui/node.js';
import { clean, display } from './format.js';

const [base,side,bar,line,dim,muted,white,purple,select,active,green,blue,gold,red,black] =
  '10121c 171a28 202437 383e55 79839f a5afc9 eceefa bba6ff 333055 9975ff 65dfbd 8dc9ff f4c77a ff838d 0c0d16'.split(' ').map(hex);
const types={integer:blue,real:gold,text:white,blob:green,null:dim};
const clamp=(n,max)=>Math.max(0,Math.min(max,n));

function surface(ui,m) {
  const {screen:s,cols:w,rows:height}=ui;
  s.clear({bg:base});
  s.hideCursor();
  m.hits=[];
  const fill=(x,y,width,rows,bg)=>s.fill(x,y,width,rows,' ',{bg});
  function text(x,y,value,fg=white,width=w-x,at=0) {
    if (width<=0 || x<0 || y<0 || x>=w || y>=height) return;
    s.put(x,y,truncate(clean(value),Math.min(width,w-x)),{fg,bg:s.bg[y*w+x],at});
  }
  function hit(x,y,width,rows,name,index,second) {
    m.hits.push({x,y,w:width,h:rows,name,index,second});
  }
  function button(x,y,label,action,fg=muted,bg,index) {
    const width=strWidth(label);
    if (bg) fill(x,y,width,1,bg);
    text(x,y,label,fg,width,bg ? BOLD : 0);
    hit(x,y,width,1,action,index);
    return x+width;
  }
  return {s,w,height,fill,text,hit,button,rule:(x,y,width)=>text(x,y,'─'.repeat(width),line,width)};
}

// Both click targets and keyboard navigation use the same cell coordinates.
function sidebar(p,m,width) {
  const {height:H,fill,text,hit,rule}=p;
  const focused=m.focus==='sidebar';
  fill(0,0,width,H-1,side);
  text(2,1,'◉',green);
  text(4,1,m.web ? 'Explorer' : m.title,white,width-5,BOLD);
  rule(0,2,width);
  const items=[];
  for (const type of ['table','view']) {
    const group=m.objects.filter(o=>o.type===type);
    if (!group.length) continue;
    if (items.length) items.push({});
    items.push({label:type==='table' ? 'TABLES' : 'VIEWS',count:group.length});
    for (const object of group) items.push({object});
  }
  const capacity=H-5;
  const cursor=items.findIndex(i=>i.object && i.object===m.objects[m.pick]);
  m.sidePage=Math.max(1,capacity-3);
  m.sidebarTop=clamp(Math.min(m.sidebarTop,Math.max(0,cursor-1)),items.length-capacity);
  m.sidebarTop=Math.max(m.sidebarTop,cursor-capacity+1);
  let y=3;
  const firstIndex=m.objects.indexOf(items.slice(m.sidebarTop).find(i=>i.object)?.object);
  let index=firstIndex;
  for (const {label,count,object} of items.slice(m.sidebarTop,m.sidebarTop+capacity)) {
    if (label) {
      text(2,y,'▾ '+label,muted,width-6,BOLD);
      text(width-3-String(count).length,y,count,dim);
    } else if (object) {
      const current=m.object===object || m.object?.name===object.name;
      const highlight=focused && index===m.pick;
      if (current || highlight) {
        fill(0,y,width,1,highlight ? purple : select);
        text(0,y,'▌',highlight ? white : active);
      }
      text(3,y,object.type==='table' ? '▦' : '◇',highlight ? black : current ? purple : dim);
      text(5,y,object.name,highlight ? black : current ? white : muted,width-6,current ? BOLD : 0);
      hit(0,y,width,1,'table',index++);
    }
    y++;
  }
  if (!items.length) text(2,y,'No objects',dim);
  const fields=m.data.info?.columns ?? [];
  if (H-y>=6 && fields.length) {
    rule(0,y++,width);
    text(2,y++,'COLUMNS',muted,width-3,BOLD);
    const room=H-2-y;
    const start=clamp(m.data.col-room+1,fields.length-room);
    for (let i=start;i<Math.min(start+room,fields.length);i++,y++) {
      const c=fields[i], fk=m.data.info.foreign.some(k=>k.from===c.name);
      const type=c.type.toUpperCase().replace(/^INTEGER$/,'INT').slice(0,4);
      text(2,y,c.pk ? '◆' : fk ? '↗' : '·',c.pk ? gold : fk ? blue : dim);
      text(4,y,c.name,i===m.data.col ? purple : muted,width-10);
      text(width-2-type.length,y,type,dim,4);
      hit(0,y,width,1,'field',i);
    }
  }
  fill(0,H-2,width,1,side);
  text(2,H-2,'●  READ ONLY',green,width-3,BOLD);
}

function header(p,m,x) {
  const {text,fill,w,button,hit,rule}=p;
  const wide=w-x>=64;
  const labels=wide ? ['  Data  ','  Schema  ','  SQL editor  '] : [' Data ',' Schema ',' SQL '];
  const start=w-1-labels.join('').length;
  if (!x) button(0,1,' ≡ ','sidebar',purple,select);
  const title=m.mode==='sql' ? 'Query' : m.object?.name ?? 'Database';
  const nameX=x ? x+2 : 4;
  text(nameX,1,title,white,start-nameX-1,BOLD);
  if (m.mode!=='sql' && m.data.info) {
    const meta=m.data.count+(m.data.count===1 ? ' row · ' : ' rows · ')+m.data.columns.length+' cols';
    const left=nameX+strWidth(title)+2;
    if (left+meta.length<start) text(left,1,meta,dim);
  }
  rule(x,2,w-x);
  let left=start;
  for (const [i,mode] of ['data','schema','sql'].entries()) {
    const selected=mode===m.mode, width=labels[i].length;
    if (selected) {
      fill(left,0,width,2,select);
      text(left,2,'━'.repeat(width),purple,width);
    }
    text(left,1,labels[i],selected ? white : muted,width,selected ? BOLD : 0);
    hit(left,0,width,3,mode);
    left+=width;
  }
}

function filterBar(p,m,x) {
  const {s,w,text,fill,button,hit}=p;
  const right=w-x>=64 ? 24 : 11, space=w-x-right-4;
  fill(x+2,3,space,1,bar);
  text(x+3,3,'/',purple);
  if (m.filtering) {
    m.input.draw(s,h('input',{id:'filter',value:m.term,maxLength:256,w:space-4,h:1,
      bg:bar,fg:white,focusStyle:{at:0},placeholder:'Filter rows',onChange:e=>{m.term=e.value;}}),
      {x:x+5,y:3,w:space-4,h:1});
    button(w-10,3,' Apply ↵ ','apply',black,green);
  } else {
    text(x+5,3,m.filter || 'Filter rows…',m.filter ? green : muted,space-6);
    hit(x+2,3,space,1,'filter');
    if (m.filter) button(x+space-1,3,' × ','reset',white,select);
    if (right===24) button(w-24,3,' ↻ Refresh ','refresh',muted);
    button(w-12,3,' ↕ Sort ','sort',m.sort ? green : muted);
  }
}

function dataGrid(p,m,x,y,g) {
  const {w,height:H,fill,text,hit,button}=p;
  const sql=m.mode==='sql', focused=m.focus!=='sidebar' && m.focus!=='editor' && !m.filtering;
  const room=w-x-2, page=H-y-3;
  m.page=page;
  fill(x,y,w-x,1,bar);
  if (!g.columns.length) {
    const error=sql && m.sqlError;
    text(x+2,y,error ? 'QUERY ERROR' : sql ? 'RESULTS' : 'DATA',error ? red : muted);
    const detail=error || (sql ? 'Run a query with F5 or Ctrl+R.' : m.object ? 'Unable to read rows.' : 'No tables or views. Press Q to run SQL.');
    wrap(detail,room-2).slice(0,Math.max(1,page-1)).forEach((line,i)=>text(x+2,y+2+i,line,error ? red : muted));
    return;
  }
  g.top=clamp(Math.max(g.row-page+1,Math.min(g.row,g.top)),g.rows.length-page);
  g.left=Math.min(g.left,g.col);
  let used=g.widths.slice(g.left,g.col+1).reduce((a,b)=>a+b,0);
  while (g.left<g.col && used>room) used-=g.widths[g.left++];
  while (g.left>0 && used+g.widths[g.left-1]<=room) used+=g.widths[--g.left];
  const end=Math.min(g.rows.length,g.top+page);
  if (g.rows.length) fill(x,y+1+g.row-g.top,w-x,1,focused ? select : bar);
  let left=x+1;
  for (let col=g.left;col<g.columns.length;col++) {
    const size=Math.min(g.widths[col],w-left-1);
    if (size<4) break;
    const current=col===g.col;
    const sorted=!sql && m.sort?.column===col;
    const name=g.columns[col].name;
    text(left+1,y,name,current ? purple : muted,size-(sorted ? 3 : 1),BOLD);
    if (sorted) text(left+size-2,y,m.sort.desc ? '▼' : '▲',green);
    if (!sql) hit(left,y,size,1,'sort',col);
    for (let i=g.top;i<end;i++) {
      const row=y+1+i-g.top;
      const cell=g.rows[i][col];
      const cursor=focused && i===g.row && current;
      if (cursor) fill(left,row,size,1,purple);
      text(left+1,row,display(cell),cursor ? black : i===g.row ? white : types[cell.kind],
        size-1,cursor ? BOLD : cell.kind==='null' ? ITALIC : 0);
      hit(left,row,size,1,'cell',i,col);
    }
    left+=size;
  }
  if (g.left) button(x,y,'◀','column',purple,undefined,g.left-1);
  if (g.widths.slice(g.left).reduce((a,b)=>a+b,0)>room)
    button(w-1,y,'▶','column',purple,undefined,g.col+1);
  if (!g.rows.length) text(x+2,y+2,m.filter && !sql ? 'No matches. Esc clears the filter.' : 'No rows',muted);
  const pos=H-2;
  fill(x,pos,w-x,1,bar);
  const n=g.rows.length;
  const position=n ? (g.offset || 0)+g.row+1 : 0;
  const status='Row '+position+' / '+(sql ? n+(g.more ? '+' : '') : g.count);
  text(x+2,pos,status,white);
  const cell=g.rows[g.row]?.[g.col];
  if (cell) {
    const label=g.columns[g.col].name+' · '+cell.kind.toUpperCase();
    const space=w-x-status.length-(sql ? 7 : 25);
    if (space>=8) text(x+status.length+4,pos,label,muted,space);
  }
  if (!sql) {
    button(w-19,pos,' ‹ Prev ','prev',g.offset ? purple : dim);
    button(w-10,pos,' Next › ','next',g.more ? purple : dim);
  }
}

function queryEditor(p,m,x) {
  const {s,w,height:H,fill,text,hit,button}=p;
  const width=w-x, height=Math.min(10,Math.max(3,Math.floor((H-10)*0.45)));
  const wide=width>=66;
  let left=x+2;
  for (const [label,short,action] of [[' ▶ Run  F5 ',' Run ','run'],[' Plan F6 ',' Plan ','plan'],
      [' History F7 ',' History ','history'],[' Clear ^U ',' Clear ','clear'],[' Chart F8 ',' Chart ','chart']])
    left=button(left,3,wide ? label : short,action,action==='run' ? black : muted,action==='run' ? green : bar)+1;
  fill(x+1,5,2,height,side);
  for (let i=0;i<height;i++) text(x+1,5+i,'│',m.focus==='editor' ? purple : line);
  m.editor.draw(s,h('editor',{id:'query',value:m.sql,w:width-5,h:height,bg:base,fg:white,focusStyle:{at:0},
    maxLength:8192,placeholder:'SELECT …',onChange:e=>{m.sql=e.value;}}),{x:x+4,y:5,w:width-5,h:height});
  if (m.focus!=='editor') s.hideCursor();
  hit(x+4,5,width-5,height,'edit');
  // Highlight the visible editor cells after TAF has laid out the caret.
  for (let row=5;row<5+height;row++) {
    const start=row*w+x+4;
    const line=s.ch.slice(start,start+width-5).map(ch=>ch.length===1 ? ch : ' ').join('');
    for (const match of line.matchAll(/--.*|'(?:''|[^'])*'|"(?:""|[^"])*"|\b(?:select|with|from|join|inner|left|right|outer|on|by|as|and|in|is|not|null|or|where|limit|offset|having|between|like|case|when|then|else|end|order|group|distinct|asc|desc|union|all|explain|query|plan|values|recursive)\b|\b\d+\b/gi)) {
      const symbol=match[0][0];
      const ink=symbol==='-' ? dim : /['"]/.test(symbol) ? green : /\d/.test(symbol) ? gold : purple;
      s.fg.fill(ink,start+match.index,start+match.index+match[0].length);
    }
  }
  const info=m.lastQuery;
  const summary=info ? (info.plan ? 'PLAN' : 'RESULTS')+'  '+(m.results.more ? 'First ' : '')+
    m.results.rows.length+(m.results.rows.length===1 ? ' row · ' : ' rows · ')+info.ms+' ms'+(info.text===m.sql ? '':' · edited') : 'F5 Run   F6 Plan   F7 History';
  text(x+2,5+height,summary,info ? green : dim,width-3);
  dataGrid(p,m,x,6+height,m.results);
}

function wrap(value,width) {
  const lines=[];
  for (const line of String(value).split(/\r?\n/)) {
    let str='', size=0;
    for (const ch of clean(line)) {
      const n=charWidth(ch);
      if (size+n>width) { lines.push(str); str=''; size=0; }
      str+=ch; size+=n;
    }
    lines.push(str);
  }
  return lines;
}

function schema(p,m,x) {
  const {w,height:H,text,fill,hit}=p;
  const info=m.data.info, width=w-x-4;
  const lines=[];
  function add(label,ink=muted) { for (const part of wrap(label,width)) lines.push({label:part,ink}); }
  function title(label) { lines.push({label,title:true,ink:purple}); }
  if (!info) add('No schema selected.');
  else {
    title('COLUMNS   '+info.columns.length);
    info.columns.forEach((c,i)=>{
      const flags=[c.pk ? 'PK '+c.pk : '', c.notnull ? 'NOT NULL' : '', c.dflt_value!==null ? 'DEFAULT '+c.dflt_value : '',
        c.hidden ? 'GENERATED' : ''].filter(Boolean).join('  ');
      lines.push({label:c.name,type:c.type || 'ANY',flags,index:i,ink:white});
    });
    add('');
    title('FOREIGN KEYS   '+info.foreign.length);
    for (const fk of info.foreign) add(fk.from+'  →  '+fk.table+'.'+(fk.to ?? '(PK)')+'    ON DELETE '+fk.on_delete,blue);
    add('');
    title('INDEXES   '+info.indexes.length);
    for (const i of info.indexes) add((i.unique ? 'UNIQUE  ' : '')+i.name+'  ('+i.columns.map(c=>c??'expression').join(', ')+')',gold);
    add('');
    title('DEFINITION');
    for (const ddl of [info.sql,...info.ddl]) add(ddl+';',green);
  }
  m.page=H-5;
  m.maxScroll=Math.max(0,lines.length-m.page);
  m.scroll=clamp(m.scroll,m.maxScroll);
  lines.slice(m.scroll,m.scroll+m.page).forEach(({label,title,ink,index,type,flags},i)=>{
    const y=i+3;
    if (title) fill(x,y,w-x,1,bar);
    const col=Math.floor(width*0.37);
    text(x+2,y,label,ink,type ? col-1 : width,title ? BOLD : 0);
    if (type) {
      text(x+2+col,y,type,blue,12);
      text(x+col+15,y,flags,gold,width-col-13);
      hit(x,y,w-x,1,'field',index);
    }
  });
  if (m.maxScroll) text(x+2,H-2,'↑ ↓  Scroll    '+(m.scroll+1)+'–'+Math.min(lines.length,m.scroll+m.page)+' / '+lines.length,dim);
}

// Use a common zero axis even for mixed positive and negative values.
// Labels retain the original SQLite value, including 64-bit integers.
function bars(g,column,width) {
  const label=g.columns.findIndex((c,i)=>i!==column && g.rows.some(r=>r[i].kind==='text'));
  const values=g.rows.map(row=>{
    const cell=row[column];
    return ['integer','real'].includes(cell.kind) && Number.isFinite(+cell.text) ? +cell.text : null;
  });
  const scale=Math.max(1e-300,...values.map(n=>Math.abs(n)));
  const min=Math.min(0,...values)/scale, max=Math.max(0,...values)/scale;
  const labelWidth=label<0 ? 5 : Math.floor(width*0.31);
  const numberWidth=Math.min(Math.floor(width/3),Math.max(5,...g.rows.map(r=>r[column].text.length)));
  const room=width-labelWidth-numberWidth-4;
  const unit=room/(max-min || 1);
  const zero=Math.round(-min*unit);
  return g.rows.map((row,i)=>{
    const n=values[i], end=Math.round(((n || 0)/scale-min)*unit);
    return {label:label<0 ? '#'+(i+1+(g.offset || 0)) : display(row[label]),
      labelWidth,zero,end,number:display(row[column]),numberWidth};
  });
}

function dialog(p,m) {
  const {s,w,height:H,text,fill,button,hit}=p;
  const d=m.modal, g=m.mode==='sql' ? m.results : m.data;
  const width=Math.min(w-4,84), inner=width-6;
  const x=Math.floor((w-width)/2), lines=[];
  const history=d.kind==='history', record=d.kind==='record', chart=d.kind==='chart';
  let title='Keyboard shortcuts';
  if (chart) {
    const col=d.metrics[d.index];
    title='Chart · '+g.columns[col].name;
    for (const bar of bars(g,col,inner)) lines.push([bar]);
  } else if (record) {
    const source=d.trail.at(-1) ?? g;
    title=d.trail.length ? 'Linked record · '+source.name : 'Record '+((g.offset || 0)+g.row+1);
    d.links=[];
    source.rows[source.row].forEach((cell,i)=>{
      const name=source.columns[i].name;
      const label=name+'   '+cell.kind.toUpperCase()+(cell.cut ? '  ·  clipped' : '');
      lines.push([label,purple]);
      const value=cell.kind==='blob' ? '0x'+cell.text+' ('+cell.size+' bytes)' : cell.text || "''";
      for (const part of wrap(value,inner)) lines.push([part,types[cell.kind]]);
      for (const fk of source.info?.foreign ?? []) {
        if (fk.seq || fk.from.toLowerCase()!==name.toLowerCase() || cell.kind==='null') continue;
        d.links.push(fk.id);
        const key=d.links.length<=9 ? '['+d.links.length+'] ' : '';
        lines.push([key+'↗ '+fk.table+(fk.to ? '.'+fk.to : ''),green,fk.id]);
      }
    });
  } else if (history) {
    title='Query history';
    m.history.forEach((sql,i)=>lines.push([(i+1)+'   '+clean(sql),white]));
  } else {
    for (const [keys,description] of [
      ['Tab','Switch pane or editor / results'],['↑ ↓ ← →','Move through rows and columns'],
      ['Enter','Open a table or inspect a row'],['1–9','Follow a record link'],['Space','Sort a column, reverse, reset'],
      ['/','Filter all rows. Enter applies'],['[   ]','Previous or next page'],
      ['B  S  Q','Data, schema, SQL editor'],['F2 F3 F4','Same tabs while editing'],
      ['F5  /  ^R','Run SQL'],['F6  /  ^P','Explain query plan'],
      ['F7','Recall a query'],['Ctrl+U','Clear editor or filter'],
      ['F8','Chart results. ← → change metric'],
      ['Ctrl+Z/Y','Undo / redo'],['R','Refresh data and schema'],
      ['X','Export page or result to CSV'],['Esc','Back, clear filter, quit'],
    ]) lines.push([keys.padEnd(12)+description,white]);
  }
  const height=Math.min(H-2,lines.length+5), y=Math.floor((H-height)/2);
  d.page=height-4;
  d.max=Math.max(0,lines.length-d.page);
  if (history) d.scroll=clamp(Math.max(d.index-d.page+1,Math.min(d.index,d.scroll)),d.max);
  d.scroll=clamp(d.scroll,d.max);
  m.hits=[];
  s.hideCursor();
  fill(x+1,y+1,width,height,black);
  s.box(x,y,width,height,{fg:purple,bg:side},{kind:'round',title:truncate(clean(title),width-11),titleStyle:{fg:white,bg:side,at:BOLD}});
  button(x+width-6,y,' × ','close',white,select);
  lines.slice(d.scroll,d.scroll+d.page).forEach(([label,ink,link],i)=>{
    if (chart) {
      const {labelWidth,zero,end,number,numberWidth}=label;
      const left=x+4+labelWidth,row=y+1+i;
      text(x+3,row,label.label,muted,labelWidth);
      text(left+zero,row,'│',dim);
      text(left+Math.min(zero,end)+(end>zero ? 1 : 0),row,'▄'.repeat(Math.abs(end-zero)),end<zero ? gold : green);
      text(x+width-numberWidth-3,row,number,white,numberWidth);
      return;
    }
    const active=history && i+d.scroll===d.index;
    if (active) fill(x+1,y+1+i,width-2,1,purple);
    text(x+3,y+1+i,label,active ? black : ink,inner);
    if (history) hit(x+1,y+1+i,width-2,1,'recall',i+d.scroll);
    if (link!==undefined) hit(x+1,y+1+i,width-2,1,'follow',link);
  });
  const bottom=y+height-2;
  if (chart) {
    button(x+2,bottom,' ← ','metric',purple,bar,-1);
    button(x+6,bottom,' → ','metric',purple,bar,1);
    text(x+10,bottom,'Metric '+(d.index+1)+'/'+d.metrics.length,muted,width-23);
  } else if (d.trail.length) text(x+2,bottom,'Depth '+d.trail.length,muted);
  else if (record) {
    button(x+2,bottom,' ← Prev ','row',purple,bar,-1);
    button(x+11,bottom,' Next → ','row',purple,bar,1);
  } else text(x+3,bottom,history ? 'Enter  Recall' : '↑ ↓  Scroll',muted);
  button(x+width-12,bottom,' Esc Back ','close',white,select);
}

function footer(p,m) {
  const {w,height:H,fill,text,hit}=p;
  const y=H-1;
  fill(0,y,w,1,bar);
  if (m.busy || m.message) {
    text(2,y,m.busy ? 'Running…    Esc  Cancel' : m.message.text,m.message?.error ? red : green,w-3,BOLD);
    return;
  }
  const hints=m.filtering ? [['Enter','Apply','apply'],['^U','Clear','clearFilter'],['Esc','Cancel','back']] :
    m.mode==='sql' ? [['F5','Run','run'],['Tab','Focus','tab'],['F6','Plan','plan'],['F7','History','history'],['F8','Chart','chart'],['X','CSV','csv']] :
    [['Tab','Focus','tab'],['/','Filter','filter'],['Q','SQL','sql'],['S','Schema','schema'],
     ['Enter','Inspect','record'],['Space','Sort','sort'],['F8','Chart','chart'],['X','CSV','csv'],['R','Refresh','refresh']];
  let x=2;
  for (const [key,desc,action] of hints) {
    if (m.mode==='schema' && ['record','sort','csv','chart'].includes(action)) continue;
    const size=key.length+desc.length+1;
    if (x+size>w-11) break;
    text(x,y,key,purple,key.length,BOLD);
    text(x+key.length+1,y,desc,muted);
    if (action) hit(x,y,size,1,action);
    x+=size+3;
  }
  text(w-8,y,'? Help',purple);
  hit(w-9,y,9,1,'help');
}

export function render(ui,m) {
  const p=surface(ui,m);
  const {w,height:H,text}=p;
  if (w<40 || H<15) {
    text(1,1,'SQLite Browser',purple);
    text(1,3,'Resize to 40 × 15',white);
    text(1,5,'Esc  Back',muted);
    return ui.flush();
  }
  const left=w<74 ? 0 : w<94 ? 20 : w<118 ? 23 : 26;
  if (left) sidebar(p,m,left);
  header(p,m,left);
  if (m.mode==='data') {
    filterBar(p,m,left);
    dataGrid(p,m,left,H>=21 ? 5 : 4,m.data);
  } else if (m.mode==='schema') schema(p,m,left);
  else queryEditor(p,m,left);
  if (!left && m.focus==='sidebar') {
    m.hits=[];
    sidebar(p,m,Math.min(32,w-6));
  }
  footer(p,m);
  if (m.modal) dialog(p,m);
  ui.flush();
}
