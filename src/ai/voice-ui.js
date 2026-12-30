import {createElement as h, useEffect, useMemo, useRef, useState} from '@lowtolerance/taf/ui';
import {Conversation} from './ui.js';

const printable = text=>text.replace(/[^ -~]/gu,'?');
const ready = 'Type a message. Enter sends.';
const working = {listen:'Listening',speak:'Reading aloud',send:'Waiting for reply'};
const failed = {listen:'No transcript. Type instead.',speak:'No audio. See reply above.',
  send:'No reply. Edit or retry.'};

function Dialog({voice,ai,reply,speaker}) {
  const [messages,show] = useState([]);
  const [value,edit] = useState('');
  const [status,notify] = useState(ready);
  const current = useRef(null);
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
    h(Conversation,{messages,speaker}),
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
