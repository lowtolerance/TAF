import {createElement as h, useEffect, useMemo, useRef, useState} from '@lowtolerance/taf/ui';
import {Transcript,usePager,incomplete} from './transcript.js';
import {providerFailed} from './evidence.js';

const printable = text=>text.replace(/[^ -~]/gu,'?');
const ready = 'Type a message. Enter sends.';
const working = {listen:'Listening',speak:'Reading aloud',send:'Waiting for reply',local:'Waiting for local reply'};
const failed = {listen:'No transcript. Type instead.',speak:'No audio. See reply above.',
  send:'No reply. Edit or retry.',local:'No local reply. Edit or retry.'};

// Never turn an agent action, denial, or failed memory operation into a
// second dispatch. A1 marks provider failures before a memory commit.
function canRecover(ai,job,error) {
  if (ai.signal || (ai.memory && !job.providerFailed)) return false;
  if (error?.name==='AbortError' || error?.name==='NotAllowedError' || error?.name==='SecurityError') return false;
  // A stopped generation can indicate a content filter or tool handoff.
  return error?.code==null || error.name==='TimeoutError' ||
    ['AI_TRUNCATED','AI_INCOMPLETE','AI_INVALID','AI_MALFORMED','AI_LIMIT'].includes(error.code);
}

function Dialog({voice,ai,reply,speaker}) {
  const [messages,show] = useState([]);
  const [value,edit] = useState('');
  const [status,notify] = useState(ready);
  const current = useRef(null);
  const pager = usePager();
  const recovery = useRef(null);
  const offer = ai?.available && typeof reply==='function' && recovery.current?.question===value.trim()
    ? recovery.current : null;
  const lifetime = useMemo(()=>{
    const signals = [voice?.signal,ai?.signal,ai?.memory?.signal].filter(Boolean);
    return AbortSignal.any(signals);
  },[voice,ai]);

  function stop() {
    recovery.current = null;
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

  // A fast callback may finish before the next draw. Never reuse the
  // previously painted draft in a second activation from the same batch.
  let canStart = !current.current;
  async function start(mode,content) {
    if (!canStart || current.current || lifetime.aborted) return;
    canStart = false;
    recovery.current = null;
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
        // Local recovery sees only the visible draft, never previous AI
        // turns or private notes. Keep its exchange out of future prompts.
        const local = mode==='local';
        const input = local || ai?.memory ? [{...question}] : turns.filter(m=>!m.local).map(m=>({...m}));
        const answer = ai?.available && !local
          ? await ai.complete(input,{signal,[providerFailed]:()=>{job.providerFailed=true;}})
          : await reply(input,{signal});
        signal.throwIfAborted();
        if (typeof answer!=='string' || !answer.trim() || answer.length>8192) throw Error();
        pager.reset();
        const response = {role:'assistant',content:answer};
        if (local) question.local = response.local = true;
        show([...turns,response].slice(-14));
        edit('');
        notify(ready);
      }
    } catch (error) {
      if (signal.aborted || lifetime.aborted || current.current!==job) return;
      if (mode==='send' && ai?.available && typeof reply==='function' && canRecover(ai,job,error))
        recovery.current = {question:content};
      if (mode==='send' && incomplete(error)) notify('Incomplete reply.');
      else notify(recovery.current ? 'No reply.' : failed[mode]);
    } finally {
      if (current.current===job) current.current = null;
    }
  }

  function key(event) {
    if (pager.key(event)) return;
    const {name,ctrl,alt,shift,super:win,hyper,meta,repeat,phase} = event.key;
    if (name==='escape') {
      if (current.current) { stop(); notify('Cancelled.'); }
      else if (value) { recovery.current = null; edit(''); notify(ready); }
      else return;
    } else if (name==='f4' && offer) {
      if (recovery.current===offer && !ctrl && !alt && !shift && !win && !hyper && !meta &&
          !repeat && phase!=='repeat' && phase!=='release') void start('local',offer.question);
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
    h(Transcript,{messages,speaker,pager}),
    h('text',{h:1,fg:busy ? 14 : 11},offer ? status+' F4 Local reply' : status),
    h('input',{h:1,accessibleLabel:'Message',placeholder:'Type here...',maxLength:512,
      value,readOnly:busy,onKeyCapture:key,
      onChange:event=>{
        if (recovery.current) { recovery.current=null; notify(ready); }
        edit(printable(event.value));
      },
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
