import {createElement as h,useEffect,useMemo,useRef,useState} from '@lowtolerance/taf/ui';

const line = (text,fg=7,bg=0)=>h('text',{h:1,fg,bg},text);
const ascii = text=>text.replace(/[^ -~]/gu,'?');
// Preserve non-ASCII evidence for review even on a CP437 display.
const quote = text=>text.replace(/[^ -~]/gu,ch=>'\\u{'+ch.codePointAt(0).toString(16)+'}');

function pages(review,result,cols,rows) {
  const lines=[];
  const size=Math.max(1,rows);
  const width=Math.max(1,cols-1);
  function add(value,fg) {
    let text=quote(value);
    while (text.length>width) {
      const space=text.slice(0,width+1).lastIndexOf(' ');
      lines.push(line(' '+text.slice(0,space>0 ? space : width),fg));
      text=text.slice(space>0 ? space+1 : width);
    }
    if (text) lines.push(line(' '+text,fg));
  }
  if (result?.mode==='generated') {
    add('Model / '+result.refs.join(', '),14);
    add(result.answer,15);
  }
  if (review) {
    if (review.question) add('Q> '+review.question,11);
    const p=review.preview;
    let described=false;
    if (p && p.cols<=cols) {
      if (p.rows<=size && lines.length%size+p.rows>size) {
        add(review.summary,11);
        described=true;
        while (lines.length%size) lines.push(line(''));
      }
      for (let i=0;i<p.rows;i++) {
        const pad=Math.floor((cols-p.cols)/2);
        // Classic clients use bold for bright foregrounds and only
        // have eight backgrounds. Keep every bright solid in the ink.
        const ch=Array(pad).fill(' '),fg=Array(pad).fill(0),bg=Array(pad).fill(0);
        for (let x=0;x<p.cols;x++) {
          const at=2*i*p.cols+x;
          const top=p.halves[at], bottom=p.halves[at+p.cols];
          if (top===bottom) {
            ch.push(top<8 ? ' ' : '█'); fg.push(top); bg.push(top<8 ? top : 0);
          } else if (bottom<8) {
            ch.push('▀'); fg.push(top); bg.push(bottom);
          } else {
            ch.push('▄'); fg.push(bottom); bg.push(top<8 ? top : top===8 ? 0 : top&7);
          }
        }
        const frame={cols:ch.length,rows:1,ch,fg,bg,at:ch.map(()=>0)};
        lines.push(h('surface',{frame,h:1,w:ch.length,decorative:true}));
      }
    }
    if (!described) add(review.summary,11);
    for (const entry of review.evidence)
      add(entry.ref+(entry.changed?' * ':'  ')+entry.text,entry.changed ? 14 : 7);
  }
  return {lines,size,count:Math.max(1,Math.ceil(lines.length/size))};
}

function Viewer({session,items}) {
  const [index,select]=useState(0);
  const [draft,edit]=useState('');
  const [review,show]=useState(null);
  const [result,answer]=useState(null);
  const [status,notify]=useState('');
  const [page,go]=useState(0);
  const [confirm,arm]=useState(false);
  const job=useRef(null);
  const nav=useRef({page:0,last:0});

  function clear() {
    const pending=job.current;
    job.current=null;
    pending?.abort();
    session.discard();
  }
  function inspect(i,text) {
    clear();
    go(0);
    arm(false);
    answer(null);
    try {
      show(session.inspect(items[i].read(),text));
      notify(session.available ? 'Local review' : 'Offline');
    } catch {
      show(null);
      notify('Cannot inspect source');
    }
  }
  useEffect(()=>{
    function end() {
      clear();
      edit('');
      show(null);
      answer(null);
      arm(false);
    }
    session.signal.addEventListener('abort',end,{once:true});
    if (!session.signal.aborted) inspect(0,'');
    return ()=>{
      session.signal.removeEventListener('abort',end);
      clear();
    };
  },[session]);

  async function send() {
    const request=job.current=new AbortController();
    arm(false);
    answer({mode:'pending'});
    notify('Waiting / Esc cancels');
    try {
      const response=await session.explain(review,{confirm:true,signal:request.signal});
      if (job.current!==request || session.signal.aborted) return;
      answer(response);
      go(0);
      notify(response.mode==='generated' ? 'Model' : 'Local fallback');
    } catch {
      if (job.current===request) notify('Refresh with Enter');
    } finally {
      if (job.current===request) job.current=null;
    }
  }

  function key(event) {
    const {name,ch,text,ctrl,alt,meta,super:superKey,hyper,repeat,phase}=event.key;
    if (name==='f10') return;
    if (job.current) {
      if (name!=='escape') return;
      clear();
      notify('Cancelled / Enter refreshes');
    } else if (name==='pageup' || name==='pagedown') {
      const {page,last}=nav.current;
      go(Math.max(0,Math.min(last,page+(name==='pageup' ? -1 : 1))));
    } else if (confirm) {
      // A paste, Enter, repeated F3 or ordinary text cannot approve a send.
      if (name==='escape' || (name==='char' && /^[nN]$/.test(ch))) arm(false);
      else if (name==='char' && /^[yY]$/.test(ch) && (!text || text===ch) &&
          !ctrl && !alt && !meta && !superKey && !hyper && !repeat &&
          phase!=='repeat' && phase!=='release') void send();
    } else if (name==='f2') {
      const next=(index+1)%items.length;
      select(next);
      edit('');
      inspect(next,'');
    } else if (name==='f3' && session.available) {
      if (!review || result || draft.trim()!==review.question) notify('Press Enter to review');
      else { go(0); arm(true); }
    } else if (name==='escape' && draft) {
      edit('');
      inspect(index,'');
    } else return;
    event.preventDefault();
    event.stopPropagation();
  }
  if (session.signal.aborted) return line('Inspection ended.');
  const busy=!!job.current;
  const help=busy ? 'Esc Cancel' : confirm ? 'Y Send   N Cancel   PgUp/Dn Review' :
    'F2 Next  Enter Find  '+(session.available?'F3 Ask  ':'')+'PgUp/Dn';
  return h('column',{grow:1},
    line(' '+(index+1)+'/'+items.length+'  '+ascii(items[index].label),15,4),
    h('container',{grow:1},({cols,rows})=>{
      const {lines,size,count}=pages(review,result,cols,rows-1);
      const selected=Math.min(count-1,page);
      nav.current={page:selected,last:count-1};
      const info=confirm ? (review.preview?'Send full image + text?':'Send reviewed text?') : status;
      return h('column',{},line(' '+info+'   '+(selected+1)+'/'+count,confirm ? 15 : 14,confirm ? 1 : 0),
        ...lines.slice(selected*size,(selected+1)*size));
    }),
    h('input',{h:1,value:draft,maxLength:512,readOnly:confirm || busy,
      placeholder:'Ask about this source...',accessibleLabel:'Question',
      onKeyCapture:key,onChange:event=>edit(ascii(event.value)),
      onActivate:event=>{
        if (!confirm && !job.current) inspect(index,ascii(event.value).trim());
      }}),
    line(' '+help,15,4));
}

export function VisionPanel({session,items}) {
  if (!Array.isArray(items) || items.length<1 || items.length>32) throw TypeError('Expected 1-32 sources');
  // Both the caller and its authorized list have a distinct lifetime.
  const Bound=useMemo(()=>function Bound() {return h(Viewer,{session,items});},[session,items]);
  // Do not leave an approval control active behind a clipped preview.
  return h('container',{grow:1},({cols,rows})=>cols<40 || rows<13
    ? line('Resize to 40x14 to review',14) : h(Bound,{}));
}
