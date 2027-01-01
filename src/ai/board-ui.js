import {createElement as h,runView} from '@lowtolerance/taf/ui';
import {Screen} from '../term/screen.js';
import {createGuide} from './guide.js';
import {createAsk} from './ask.js';

const colors={post:11,event:14,file:10,app:13,help:15};
const fit=(s,w)=>s.length>w ? s.slice(0,w-3)+'...' : s;
// Use a reversible ASCII representation for exact review on every terminal.
const quote=value=>JSON.stringify(value).replace(/[^ -~]/gu,ch=>'\\u{'+ch.codePointAt(0).toString(16)+'}');
const clean=value=>value.replace(/[^ -~]/gu,'?');
const single=key=>key.name==='char' && /^[ -~]$/.test(key.ch) && (!key.text || key.text===key.ch);

function wrap(text,width) {
  const rows=[];
  while (text.length>width) {
    const cut=text.lastIndexOf(' ',width);
    rows.push(text.slice(0,cut>0 ? cut : width));
    text=text.slice(cut>0 ? cut+1 : width);
  }
  if (text) rows.push(text);
  return rows;
}

// Dawn across the docks. Two samples per cell keep the wake and reflections
// visible under the eight background colors of a classic BBS client.
function skyline(width) {
  const frame=new Screen(width,7),sun=Math.floor(width*.38),tower=Math.floor(width*.77);
  const ink=Array.from({length:14},(_,y)=>new Uint8Array(width).fill(
    [1,1,1,5,5,13,12,6,4,4,1,1,1,0][y]));
  for(let x=0;x<width;x++) {
    const dx=Math.abs(x-sun);
    for (let y=0;y<8;y++) {
      if (dx*dx+(y-6)**2<25) ink[y][x]=y<5?15:14;
      else if ((y===2 || y===4) && x>1 && x<sun-5 && Math.sin(.23*x+y*2)>.35) ink[y][x]=9;
      const ridge=6+Math.round(1.5*Math.sin(x*.31)+Math.cos(x*.59));
      if (y>=ridge && dx>5) ink[y][x]=y===ridge?1:0;
    }
    for(let y=8;y<14;y++) {
      const phase=(x*19+4*y*y)%13;
      if (dx<y-4 && phase<8) ink[y][x]=phase<3?14:6;
      else if (phase<3) ink[y][x]=y<11?3:4;
    }
  }
  for (let x=Math.round(width*.56);x<width;) {
    const height=2+(x*37%5),w=3+x%4;
    for (let y=9-height;y<=9;y++) for(let i=x;i<Math.min(width,x+w);i++) {
      ink[y][i]=y<8 && i!==x && (y+i*3)%5===0 ? 14 : 0;
      if (y===9 && i%4===1) ink[y][i]=6;
    }
    x+=w;
  }
  for (let y=0;y<9;y++) {
    ink[y][tower]=y===0?14:0;
    if (y>=3) ink[y][tower-1]=ink[y][tower+1]=y===3 ? 11 : 0;
  }
  for (let y=0;y<7;y++) for (let x=0;x<width;x++) {
    const a=ink[y*2][x],b=ink[y*2+1][x];
    if (a===b) frame.set(x,y,'█',a,0);
    else if (b<8) frame.set(x,y,'▀',a,b);
    else frame.set(x,y,'▄',b,a&7);
  }
  for (let x=4;x<width;x+=13) if (x!==tower) frame.set(x,0,'·',15,1);
  return frame.snapshot();
}

function pages(mode,item,review,result,width) {
  const rows=[];
  const add=(s,fg)=>rows.push(...wrap(s,width-2).map(line=>[line,fg]));
  if (mode==='detail'||mode==='source') {
    add(item.kind.toUpperCase()+' / '+clean(item.title),colors[item.kind]);
    rows.push(['']);
    add(clean(item.summary),15);
  } else if (mode==='answer') {
    const excerpt=({ref,text})=>add(ref+'  '+quote(text),15);
    add('Original excerpts',11);
    for (const row of review.evidence) if (result.refs.includes(row.ref)) excerpt(row);
    add('Model / '+result.refs.join(', '),14);
    add(clean(result.answer),15);
    for (const row of review.evidence) if (!result.refs.includes(row.ref)) excerpt(row);
  } else {
    if (mode==='review') add(review.question ?
      'Send this question and these entries to the local model?' :
      'Send only these excerpts to the local model?',14);
    else add('Sent for explanation',14);
    if (review.question) add('Q   '+quote(review.question),15);
    add(review.summary,11);
    for (const {ref,text} of review.evidence) add(ref+'  '+quote(text),15);
  }
  return rows;
}

export async function runBoard(ui,options) {
  if (options.identity?.signal?.aborted || options.grant?.aborted) return null;
  const guide=createGuide(options), board=guide.board;
  const marked=new Set();
  let comparison,sourceIndex,returnPage=0,ask;
  const service=()=>comparison?.question ? ask : guide;
  const originals=()=>comparison && service().sources(comparison);
  async function askBoard(question) {
    // Even a host with AI explanations enabled must separately opt into
    // sending caller text. Restrict the second view to the original grants.
    if (!ask) {
      const enabled=board.available && options.allowQuestionText===true;
      ask=createAsk({identity:options.identity,grant:board.signal,enabled,
        provider:enabled?options.provider:undefined,timeoutMs:options.timeoutMs,
        items:options.items.map(({id})=>board.read(id)).filter(Boolean),
        authorize:id=>!!board.read(id)});
    }
    try {
      const match=await ask.prepare(question);
      if (!match.evidence.length) {
        notice='No matches. Try another question.';
        return;
      }
      comparison=match;
      mode='compare';page=0;notice='';draft='';
    } catch (err) {
      if (err.code!=='ASK_DENIED') throw err;
      stopCompare();
      notice='Entry unavailable. Try again.';
    }
  }
  function reviewSelection(ids) {
    try { return guide.review(ids); }
    catch (err) {
      if (err.code!=='GUIDE_DENIED') throw err;
      stopCompare();
      notice='Selection changed. Search again.';
      marked.clear();
    }
  }
  function startCompare() {
    const selected=marked.size ? [...marked] : items.slice(cursor,cursor+3).map(item=>item.id);
    if (selected.length<2) {notice='Choose at least two entries.';return;}
    comparison=reviewSelection(selected);
    if (comparison) {mode='compare';page=0;notice='';}
  }
  function stopCompare() {
    clear();
    ask?.discard();
    comparison=sourceIndex=undefined;
    mode='list';notice='';
  }
  let query=options.query??'',draft='',items=[],cursor=0,mode='list',notice='';
  let review,result,request,page=0,last=0,capacity=1,exit,art;
  const revoked=()=>exit?.(null);
  board.signal.addEventListener('abort',revoked,{once:true});

  function clear() {
    request?.abort();
    request=review=result=undefined;
    board.discard();
    page=0;
  }
  async function load(text) {
    clear();
    marked.clear();
    items=await board.search(text);
    query=text.trim();
    mode='list';
    notice='';
    cursor=0;
  }
  function current() {
    const id=items[cursor]?.id;
    return id && board.read(id);
  }
  function cancel() {
    if (comparison?.question) {
      request?.abort();
      request=review=result=undefined;
      mode='compare';page=0;
    } else if (comparison) {
      const ids=guide.sources(comparison).map(item=>item.id);
      stopCompare();
      if (ids.length) {
        comparison=reviewSelection(ids);
        if (comparison) mode='compare';
      }
    } else {
      clear();
      mode='detail';
    }
    if (!notice) notice='Cancelled';
  }
  function resize() {
    if (mode==='review') cancel();
    page=0;
  }

  function render(ctx) {
    const {cols,rows}=ctx;
    exit=ctx.exit;
    if (board.signal.aborted) {exit(null);return h('text',{},'Closed');}
    if (cols<40 || rows<14) return h('text',{fg:14},'Resize to 40x14 / Esc exits');
    const width=Math.min(cols,100),height=Math.min(rows,32);
    const lines=[],wide=width>=64;
    const cell=(w,text,fg=7,bg=0,accessibleLabel)=>h('text',{
      w,h:1,fg,bg,overflow:'clip',decorative:!text.trim(),accessibleLabel
    },fit(text,w).padEnd(w));
    const row=(...parts)=>lines.push(h('row',{h:1},...parts));
    const line=(text,fg,bg)=>lines.push(cell(width,text,fg,bg));
    const bar=(left,right,fg=15,bg=4)=>row(cell(width-right.length-2,' '+left,fg,bg),cell(right.length+2,' '+right,14,bg));
    const panel=()=>h('column',{w:width,x:Math.floor((cols-width)/2)},...lines);
    const sources=originals();
    const item=comparison ? sources[sourceIndex??0] : current();
    const browsing=mode==='list'||mode==='find';
    bar(wide?' DAYBREAK   /   BOARD INTELLIGENCE':' DAYBREAK',board.available?'LOCAL AI':'AI OFF');
    const landscape=height>=22 && (browsing || mode==='question') ? 7 : 0;
    if (landscape) {
      if (art?.cols!==width) art=skyline(width);
      lines.push(h('surface',{w:width,h:7,decorative:true,frame:art}));
    }
    if (mode==='question') {
      bar('ASK DAYBREAK',draft.length+' / 80',15,6);
      line(' Search public entries on this board.',11);
      line(' Keep passwords and private data out.',7);
      line('',7);
      const input=Array.from({length:3},(_,i)=>(draft+'_').slice(i*(width-4),(i+1)*(width-4)));
      for (let i=0;i<3;i++) line((i?'   ':' ? ')+(input[i]??''),15,4);
      line('',7);
      line(' Try asking when an event starts.',11);
      for(let i=0;i<height-landscape-13;i++) line('',7);
      line(board.available && options.allowQuestionText===true ?
        ' Model requests need a second review.' : ' Questions stay on this board.',7);
      line(' '+(notice||'Enter finds matching sources.'),14);
      line(' Backspace Edit   Enter Find   Esc Back',15,4);
    } else if (browsing) {
      capacity=height-landscape-7;
      const first=Math.floor(cursor/capacity)*capacity;
      bar(query?'SEARCH RESULTS':'YOUR BRIEFING',items.length ? (cursor+1)+' / '+items.length : '0 results',15,6);
      if (mode==='find') line(' / '+draft.slice(4-width)+'_',0,7);
      else line(query?' / '+clean(query):'   '+(wide?'News, dates, apps, downloads and help':'Across the board'),11);
      for (let i=first;i<first+capacity;i++) {
        const record=items[i], active=i===cursor;
        if (!record) {line(!i?' No matches. Press / to search.':'',14);continue;}
        const shown=active ? item : board.read(record.id);
        if (!shown) {line('   No longer available',7);continue;}
        const bg=active?4:0;
        const pin=marked.has(record.id);
        row(cell(3,(pin?'*':' ')+(active?'> ':'  '),14,bg,
          pin?(active?'Selected and marked':'Marked'):active?'Selected':undefined),cell(7,record.kind.toUpperCase(),colors[record.kind],bg),
          cell(width-10,clean(record.title),active?15:7,bg,clean(record.title)));
      }
      const excerpt=item?wrap(clean(item.summary),width-2):[];
      line(' '+(excerpt[0]??''),15);
      line(' '+(excerpt[1]??''),7);
      const hint=wide?'Up/Down select   M Mark ('+marked.size+'/3)   C Compare   PgUp/PgDn move':
        'M Mark ('+marked.size+'/3)   C Compare   Up/Down';
      line(' '+(mode==='find'?'Enter searches. Esc cancels.':notice||hint),14);
      line(mode==='find'?' Type keywords    Backspace edits':' / Search  ? Ask  Enter Detail  Esc Exit',15,4);
    } else if (!item) {
      line(' No longer available. Esc returns.',14);
    } else {
      const comparing=mode==='compare'||mode==='compared';
      const content=[];
      if (comparing) {
        const add=(text,fg)=>content.push(...wrap(clean(text),width-2).map(part=>[part,fg]));
        if (comparison.question) {
          add('Q   '+comparison.question,11);
          content.push(['']);
        }
        // Keep each source's original number, including on a page where
        // the cited entries appear first. Number keys still open the same ID.
        const original=i=>{
          const entry=sources[i];
          const display=result ? quote : clean;
          add('S'+(i+1)+'  '+entry.kind.toUpperCase()+' / '+display(entry.title),colors[entry.kind]);
          add(display(entry.summary),15);
          content.push(['']);
        };
        const cited=i=>result?.refs.includes('S'+(i+1));
        if (result) {
          for (const i of sources.keys()) if (cited(i)) original(i);
          add((comparison.question?'AI answer / ':'AI comparison / ')+result.refs.join(', '),14);
          add(result.answer,15);
          content.push(['']);
        }
        for (const i of sources.keys()) if (!cited(i)) original(i);
        content.pop();
      } else content.push(...pages(mode,item,review,result,width));
      const count=height-4;
      last=Math.max(0,Math.ceil(content.length/count)-1);
      page=Math.min(page,last);
      const label={detail:'DETAILS',review:'REVIEW',waiting:'WAITING',answer:'EXPLANATION',
        compare:comparison?.question?'LOCAL SOURCES':'COMPARE',
        compared:comparison?.question?'ASK DAYBREAK':'AI COMPARISON',source:'SOURCE S'+(sourceIndex+1)}[mode];
      bar(label,(page+1)+' / '+(last+1),15,mode==='review'?1:6);
      for(let i=0;i<count;i++) {
        const [text='',color]=content[page*count+i]??[];
        line(' '+text,color);
      }
      const prompts={compare:notice || 'Number keys show source details.',
        compared:'Check the cited sources before use.',source:'Enter returns your choice.',detail:notice || (last?'PgUp/PgDn read more':'Enter returns your choice.'),
        review:'Read each page before sending.',
        answer:'Check references against the source.',waiting:'Waiting for local model...'};
      lines.push(h('status',{h:1,label:' '+prompts[mode],fg:14,accessibleLabel:prompts[mode]}));
      const choose=(sources?.length===1?' 1 Details  ':' 1-'+(sources?.length??0)+' Details  ')+(last?'PgUp/Dn  ':'');
      const keys={compare:choose+(service().available?'F3 AI  ':'')+'Esc Back',compared:choose+'Esc Back',
        source:' Enter Open   PgUp/Dn   Esc '+(comparison?.question?'Sources':'Compare'),detail:' Enter Open   '+(board.available?'F3 AI   ':'')+'Esc Back',
        review:page===last?' Y Send   N Cancel   PgUp Review':' PgDn Next   PgUp Back   N Cancel',
        answer:' PgUp/PgDn scroll   Esc Back',waiting:' Esc Cancel'};
      line(keys[mode],15,4);
    }
    return panel();
  }

  async function onKey({key},ctx) {
    if (board.signal.aborted) return ctx.exit(null);
    if (key.ctrl || key.alt || key.meta || key.super || key.hyper || key.phase==='release') return;
    const k=key.name;
    if (ctx.cols<40 || ctx.rows<14) {
      if (k==='escape') ctx.exit(null);
      return;
    }
    if (mode==='question') {
      notice='';
      if (k==='escape') {draft='';mode='list';}
      else if (k==='enter') {
        if (draft.trim()) await askBoard(draft);
        else notice='Type a question first.';
      } else if (k==='backspace') draft=draft.slice(0,-1);
      else if (single(key) && draft.length<80) draft+=key.ch;
      return;
    }
    if (mode==='find') {
      if (k==='escape') mode='list';
      else if (k==='enter') await load(draft);
      else if (k==='backspace') draft=draft.slice(0,-1);
      else if (single(key) && draft.length<80) draft+=key.ch;
      return;
    }
    if (k==='escape') {
      if (mode==='list') return ctx.exit(null);
      if (mode==='waiting' || mode==='review') return cancel();
      if (comparison) {
        if (mode==='source') {
          sourceIndex=undefined;
          mode=result?'compared':'compare';page=returnPage;
        } else stopCompare();
        return;
      }
      if (mode==='answer') {clear();mode='detail';return;}
      const selected=cursor;
      await load(query);
      cursor=Math.min(selected,Math.max(0,items.length-1));
      return;
    }
    if (mode==='list') {
      notice='';
      if (single(key) && !key.repeat && key.phase!=='repeat' && key.ch.toLowerCase()==='m') {
        const entry=current();
        if (entry && !marked.delete(entry.id)) {
          if (marked.size===3) notice='Three marked. M removes a mark.';
          else marked.add(entry.id);
        }
      } else if (single(key) && key.ch.toLowerCase()==='c') startCompare();
      else if (single(key) && key.ch==='?') {draft='';mode='question';}
      else if (single(key) && key.ch==='/') {draft='';mode='find';}
      else if (k==='up' || k==='down' || k==='pageup' || k==='pagedown') {
        const delta={up:-1,down:1,pageup:-capacity,pagedown:capacity}[k];
        cursor=Math.max(0,Math.min(cursor+delta,items.length-1));
      } else if (k==='home') cursor=0;
      else if (k==='end') cursor=Math.max(0,items.length-1);
      else if (k==='enter' && current()) {mode='detail';notice='';}
      return;
    }
    const sources=originals();
    if (comparison && !sources.length) {
      stopCompare();
      await load(query);
      notice='Selection no longer available.';
      return;
    }
    const record=comparison?sources[sourceIndex??0]:current();
    if (!record) return load(query);
    if (mode==='waiting') return;
    if (k==='pageup' || k==='up') page=Math.max(0,page-1);
    else if (k==='pagedown' || k==='down') page=Math.min(last,page+1);
    else if ((mode==='detail'||mode==='source') && k==='enter') ctx.exit(record.id);
    else if ((mode==='compare'||mode==='compared') && single(key) && /^[123]$/.test(key.ch)) {
      if (!sources[Number(key.ch)-1]) return;
      returnPage=page;
      sourceIndex=Number(key.ch)-1;
      mode='source';page=0;
    } else if (mode==='compare' && k==='f3' && service().available) {
      if (comparison.question) {
        const question=comparison.question;
        comparison=undefined;
        await askBoard(question);
        if (!comparison) {mode='list';return;}
        review=comparison;
      } else review=comparison=reviewSelection(sources.map(item=>item.id));
      if (!review) return;
      mode='review';page=0;notice='';
    }
    else if (mode==='detail' && k==='f3' && board.available) {
      review=board.inspect(record.id);
      mode='review';page=0;
    } else if (mode==='review' && single(key) && !key.repeat && key.phase!=='repeat') {
      if (key.ch.toLowerCase()==='n') return cancel();
      if (key.ch.toLowerCase()!=='y' || page!==last) return;
      const active=request=new AbortController();
      mode='waiting';page=0;
      const send=comparison?.question ? ask.answer : comparison ? guide.explain : board.explain;
      send(review,{confirm:true,signal:active.signal}).then(response=>{
        if (request!==active) return;
        if (response.mode==='generated') {result=response;mode=comparison?'compared':'answer';}
        else {mode=comparison?'compare':'detail';notice='Model unavailable. Local details kept.';}
      },()=>{
        if (request===active) {mode=comparison?'compare':'detail';notice='Review unavailable.';}
      }).finally(()=>{
        if (request===active) {request=undefined;ctx.invalidate();}
      });
    }
  }
  try {
    await load(query);
    const id=await runView(ui,render,{onKey,onResize:resize});
    if (!id || board.signal.aborted) return null;
    if (comparison && originals()[sourceIndex]?.id!==id) return null;
    return board.read(id) ? id : null;
  } catch (error) {
    if (board.signal.aborted) return null;
    throw error;
  } finally {
    board.signal.removeEventListener('abort',revoked);
    clear();
    ask?.dispose();
    guide.dispose();
  }
}
