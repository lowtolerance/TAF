import {createElement as h, useEffect, useMemo, useRef, useState} from '@lowtolerance/taf/ui';

const printable = text=>text.replace(/[^ -~]/gu,'?');
const ready = 'Type a message. Enter sends.';
const working = {listen:'Listening',speak:'Reading aloud',send:'Waiting for reply'};
const failed = {listen:'No transcript. Type instead.',speak:'No audio. See reply above.',
  send:'No reply. Edit or retry.'};

// Captions are printable single-cell text. Keep whole words together and
// make the entire exchange reachable even if readback is unavailable.
function captions(messages,speaker,cols) {
  const lines = [];
  const width = Math.max(1,cols);
  for (const {role,content} of messages) {
    const user = role==='user';
    const prefix = (user ? 'You' : printable(speaker))+'> ';
    for (const line of (prefix+content).split(/\r?\n/)) {
      const text = printable(line);
      let start = 0;
      while (text.length-start>width) {
        const space = start+text.slice(start,start+width+1).lastIndexOf(' ');
        const end = space>start ? space : start+width;
        lines.push({user,text:text.slice(start,end)});
        start = end+(space>start ? 1 : 0);
      }
      lines.push({user,text:text.slice(start)});
    }
  }
  return lines;
}

function Dialog({voice,ai,reply,speaker}) {
  const [messages,show] = useState([]);
  const [value,edit] = useState('');
  const [status,notify] = useState(ready);
  const current = useRef(null);
  const [offset,scroll] = useState(0);
  const pages = useRef({back:0,last:0});
  const lifetime = useMemo(()=>{
    const signals = [voice?.signal,ai?.signal,ai?.memory?.signal].filter(Boolean);
    return AbortSignal.any(signals);
  },[voice,ai]);

  function stop() {
    const work = current.current;
    current.current = null;
    work?.abort();
  }
  useEffect(()=>{
    function end() {
      stop();
      edit('');
      show([]);
      notify('Session ended.');
    }
    function revoked() {
      if (lifetime.aborted) return;
      if (current.current?.mode!=='send') stop();
      notify('Voice off. Keyboard available.');
    }
    lifetime.addEventListener('abort',end,{once:true});
    voice?.access.addEventListener('abort',revoked,{once:true});
    return ()=>{
      lifetime.removeEventListener('abort',end);
      voice?.access.removeEventListener('abort',revoked);
      stop();
    };
  },[lifetime]);

  async function start(mode,content) {
    if (current.current || lifetime.aborted) return;
    const job = current.current = new AbortController();
    job.mode = mode;
    const {signal} = job;
    notify(working[mode]);
    try {
      if (mode==='listen') {
        const draft = await voice.listen({signal});
        signal.throwIfAborted();
        // The exact text shown for review is the text sent by Enter.
        edit(printable(draft));
        notify('Review or edit. Enter sends.');
      } else if (mode==='speak') {
        await voice.speak(content.replace(/[\r\n\t]+/g,' '),{signal});
        signal.throwIfAborted();
        notify(ready);
      } else {
        const question = {role:'user',content};
        const turns = [...messages,question];
        const input = turns.map(m=>({...m}));
        const answer = ai?.available
          ? await ai.complete(ai.memory ? [{...question}] : input,{signal})
          : await reply(input,{signal});
        signal.throwIfAborted();
        if (typeof answer!=='string' || !answer.trim() || answer.length>8192) throw Error();
        scroll(0);
        show([...turns,{role:'assistant',content:answer}].slice(-14));
        edit('');
        notify(ready);
      }
    } catch {
      if (!signal.aborted) notify(failed[mode]);
    } finally {
      if (current.current===job) current.current = null;
    }
  }

  function key(event) {
    const {name} = event.key;
    if (name==='escape') {
      if (current.current) { stop(); notify('Cancelled.'); }
      else if (value) { edit(''); notify(ready); }
      else return;
    } else if (name==='pageup' || name==='pagedown') {
      const {back,last} = pages.current;
      scroll(Math.max(0,Math.min(last,back+(name==='pageup'?1:-1))));
    } else if (name==='f2' && voice?.canListen) {
      if (!current.current) {
        if (value) notify('Send or clear your draft first.');
        else void start('listen');
      }
    } else if (name==='f3' && voice?.canSpeak) {
      if (!current.current) {
        if (messages.length) void start('speak',messages.at(-1).content);
        else notify('No reply to read yet.');
      }
    } else return;
    event.preventDefault();
    event.stopPropagation();
  }

  if (lifetime.aborted) return h('text',{},'Session ended.');
  if (!ai?.available && !reply) return h('text',{},'No conversation provider.');
  const busy = !!current.current;
  const help = [voice?.canListen && 'F2 Mic',voice?.canSpeak && 'F3 Read','Enter Send','Esc Clear'];
  return h('column',{},
    h('container',{grow:1},({cols,rows})=>{
      const lines = captions(messages,speaker,cols);
      const size = Math.max(1,lines.length>rows ? rows-1 : rows);
      const last = Math.max(0,Math.ceil(lines.length/size)-1);
      const back = Math.min(offset,last);
      pages.current = {back,last};
      const end = lines.length-back*size;
      const visible = lines.slice(Math.max(0,end-size),end);
      return h('column',{},
        last>0 && rows>1 ? h('text',{h:1,fg:14},'PgUp/PgDn   '+(last-back+1)+'/'+(last+1)) : null,
        ...visible.map(line=>h('text',{h:1,fg:line.user ? 11 : 7},line.text)));
    }),
    h('text',{h:1,fg:busy ? 14 : 11},status),
    h('input',{h:1,accessibleLabel:'Message',placeholder:'Type here...',maxLength:512,
      value,readOnly:busy,onKeyCapture:key,
      onChange:event=>edit(printable(event.value)),
      onActivate:event=>{
        const question = printable(event.value).trim();
        if (!current.current && question) void start('send',question);
      }}),
    h('text',{h:1,fg:14},busy ? 'Esc Cancel' : help.filter(Boolean).join('  ')));
}

export function VoiceAssistant({voice,ai,reply,speaker='Desk'}) {
  // Replacing the caller also replaces captions, draft, and pending work.
  const Session = useMemo(()=>function Session(props) {
    return h(Dialog,{voice,ai,...props});
  },[voice,ai]);
  return h(Session,{reply,speaker});
}
