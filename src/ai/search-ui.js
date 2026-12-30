import {createElement as h, useEffect, useMemo, useRef, useState} from '@lowtolerance/taf/ui';

const modes = {keyword:'Keyword',hybrid:'Hybrid',fallback:'Keyword fallback'};
const stale = 'Results changed. Search again.';
const printable = value => value.replace(/[\t\r\n]+/g,' ').replace(/[^ -~]/gu,'?');
const line = (text,fg=7) => h('text',{h:1,fg},text);

function Results({hits,index}) {
  return h('container',{grow:1},({rows,cols})=>{
    if (!hits.length || cols < 1 || rows < 1) return null;
    const selected = hits[index];
    const preview = Math.min(5,Math.floor(rows/2));
    const capacity = rows-preview;
    const start = Math.max(0,Math.min(index-Math.floor(capacity/2),hits.length-capacity));
    const list = hits.slice(start,start+capacity).map((hit,i)=>{
      const active = i+start === index;
      const label = (active ? '> ' : '  ')+'['+hit.kind+'] '+printable(hit.title);
      return line(label.slice(0,cols),active ? 14 : 7);
    });
    if (preview > 0) {
      list.push(line(printable(selected.app+' / '+selected.title).slice(0,cols),11));
      if (preview > 1)
        list.push(h('text',{h:preview-1,fg:7,wrap:'word'},printable(selected.snippet)));
    }
    return h('column',{},...list);
  });
}

function Session({search,onSelect}) {
  const [value,setValue] = useState('');
  const [status,setStatus] = useState('Search messages, docs, files and apps');
  const [result,setResult] = useState(null);
  const [index,select] = useState(0);
  const pending = useRef(null);

  function cancel() {
    const job = pending.current;
    pending.current = null;
    job?.abort();
  }
  function reset(message) {
    cancel();
    setResult(null);
    select(0);
    setStatus(message);
  }
  useEffect(()=>{
    const end = () => { reset('Session ended.'); setValue(''); };
    search.signal.addEventListener('abort',end,{once:true});
    return ()=>{
      search.signal.removeEventListener('abort',end);
      cancel();
    };
  },[search]);

  async function submit(text) {
    if (pending.current || !text.trim()) return;
    reset('Searching...');
    const job = pending.current = new AbortController();
    try {
      const next = await search.query(text.trim(),{signal:job.signal});
      if (pending.current !== job || search.signal.aborted) return;
      setResult(next);
      setStatus(modes[next.mode]+' | No results');
    } catch {
      if (pending.current === job) setStatus('Search failed. Enter to retry.');
    } finally {
      if (pending.current === job) pending.current = null;
    }
  }

  if (search.signal.aborted) return line('Session ended.');
  // Never silently shift a selection to a different record on revocation.
  function resolve(hit) {
    try { return search.resolve(hit); } catch { return undefined; }
  }
  const hits = result ? result.hits.map(resolve) : [];
  const changed = hits.some(hit=>!hit);
  const browsing = !changed && hits.length > 0;
  function activate({value}) {
    if (search.signal.aborted) return;
    if (!browsing || !onSelect) {
      void submit(value);
      return;
    }
    const current = resolve(result.hits[index]);
    if (!current || search.signal.aborted) return reset(stale);
    return onSelect(current);
  }
  function key(event) {
    const {name} = event.key;
    if (name === 'escape' && (pending.current || result)) {
      reset(pending.current ? 'Search cancelled.' : 'Edit your search.');
    } else if (browsing && (name === 'up' || name === 'down')) {
      select(i=>Math.max(0,Math.min(hits.length-1,i+(name==='up' ? -1 : 1))));
    } else return;
    event.preventDefault();
    event.stopPropagation();
  }
  const help = pending.current ? 'Esc cancels' : browsing
    ? 'Up/Down | Enter '+(onSelect ? 'opens' : 'searches')+' | Esc edits' : 'Enter to search';
  return h('column',{},
    line(changed ? stale : browsing ? modes[result.mode]+' | '+(index+1)+' of '+hits.length : status,11),
    h('input',{h:1,accessibleLabel:'Search',placeholder:'Type a search...',maxLength:256,
      value,onKeyCapture:key,onActivate:activate,
      onChange:event=>{
        reset('Search');
        setValue(printable(event.value));
      }}),
    h(Results,{hits:browsing ? hits : [],index}),
    line(help,14));
}

export function SearchBox({search,onSelect}) {
  // Replace the entire component lifetime when the caller changes.
  const Bound = useMemo(()=>function Bound({onSelect}) {
    return h(Session,{search,onSelect});
  },[search]);
  return h(Bound,{onSelect});
}
