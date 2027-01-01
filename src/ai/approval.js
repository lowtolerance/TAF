import {createElement as h, useEffect, useMemo, useState} from '@lowtolerance/taf/ui';
import {Assistant} from './ui.js';

// Only the host that holds the channel can mount its reviewer. There is no
// "approve the current request" function on an AI service or a model tool.
const mounts = new WeakMap();

// JSON quoting keeps quotes, slashes and control characters unambiguous.
// Escape UTF-16 code units individually so even CP437 can display them all.
function quoted(value) {
  if (Object.is(value,-0)) return '-0';
  return JSON.stringify(value).replace(/[^ -~]/g,
    ch => '\\u'+ch.charCodeAt(0).toString(16).padStart(4,'0'));
}

function details({name,description,effect,args}) {
  const lines = ['Tool '+quoted(name),'Effect '+quoted(effect),'Purpose '+quoted(description)];
  const entries = Object.entries(args);
  lines.push(entries.length ? 'Arguments' : 'No arguments');
  for (const [key,value] of entries) lines.push(quoted(key)+' = '+quoted(value));
  return lines;
}

export function createApprovalChannel() {
  let show, pending;
  // A per-request prompt distinguishes successive confirmations. The number
  // is displayed in full and is not a credential.
  let serial = Math.floor(Math.random()*90000)+10000;
  const channel = Object.freeze({
    async approve(request,{signal}) {
      if (!show || pending || signal.aborted) return false;
      const lines = details(request);
      return new Promise(resolve => {
        const cancel = () => settle(false);
        function settle(allowed) {
          if (pending !== review) return;
          pending = undefined;
          signal.removeEventListener('abort',cancel);
          resolve(allowed === true && !signal.aborted);
          show?.(null);
        }
        const review = {lines,code:'YES '+(++serial),settle};
        pending = review;
        signal.addEventListener('abort',cancel,{once:true});
        show(review);
      });
    }
  });
  mounts.set(channel,listener => {
    if (show) throw new Error('Approval channel already mounted');
    show = listener;
    return () => {
      show = undefined;
      pending?.settle(false);
    };
  });
  return channel;
}

function Review({review,cols,rows}) {
  const [page,setPage] = useState(0);
  const [entry,setEntry] = useState('');
  const {code,lines,settle} = review;
  const blocked = cols < 40 || rows < 7;
  useEffect(() => { if (blocked) settle(false); },[blocked,settle]);
  if (blocked) return h('text',{},'Review too small. Denied.');

  const wrapped = [];
  for (const line of lines)
    for (let i=0;i<line.length;i+=cols) wrapped.push(line.slice(i,i+cols));
  const count = rows-4;
  const pages = Math.ceil(wrapped.length/count);
  const last = page === pages-1;
  function handle(event) {
    event.preventDefault();
    event.stopPropagation();
    const {name,ch,ctrl,alt,meta,super:superKey,hyper} = event.key;
    if (name === 'escape' || (name === 'char' && /^[nN]$/.test(ch))) return settle(false);
    if (ctrl || alt || meta || superKey || hyper) return;
    if (name === 'enter') return settle(last && entry === code);
    if (name === 'left' || name === 'right') {
      setEntry('');
      setPage(Math.min(pages-1,Math.max(0,page+(name==='right'?1:-1))));
    } else if (last && name === 'backspace') setEntry(prev=>prev.slice(0,-1));
    else if (last && name === 'char' && typeof ch === 'string' && /^[ -~]$/.test(ch))
      setEntry(prev=>prev.length <= code.length ? prev+ch.toUpperCase() : prev);
  }

  return h('column',{grow:1,onKeyCapture:handle},
    h('text',{h:1,fg:14},'Tool approval  '+(page+1)+'/'+pages),
    h('column',{grow:1},...wrapped.slice(page*count,(page+1)*count)
      .map(line=>h('text',{fg:7,h:1},line))),
    h('text',{h:1,fg:11},pages>1 ? 'Left/Right pages | Esc or N denies' : 'Esc or N denies'),
    h('text',{h:1,fg:14},last ? 'Type '+code+' and Enter to allow once' : 'Review every page to allow once'),
    h('text',{h:1,focusable:true,autoFocus:true,fg:15},last ? '> '+entry : 'Right for next page'));
}

function Host({ai,approvals}) {
  const [review,show] = useState(null);
  useEffect(()=>mounts.get(approvals)(show),[approvals]);
  // Hide the chat without tearing down its active stream. The modal owns
  // keyboard and pointer routing. A resize starts a fresh review on page one.
  return h('column',{},
    h('layer',{hidden:!!review,grow:1},h(Assistant,{ai})),
    review && h('container',{id:'taf-agent-review',modal:true,grow:1},({cols,rows}) =>
      h(Review,{review,cols,rows,key:review.code+'-'+cols+'-'+rows})));
}

export function AgentAssistant({ai,approvals}) {
  const Session = useMemo(()=>function Session() { return h(Host,{ai,approvals}); },[ai,approvals]);
  return ai?.available ? h(Session,{}) : h(Assistant,{ai});
}
