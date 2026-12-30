import {createElement as h, useEffect, useMemo, useRef, useState} from '@lowtolerance/taf/ui';

// Keep model output in printable cells, even on a legacy terminal.
const printable = value => value.replace(/[^ -~\n]/gu, '?');

export function Conversation({messages,speaker='AI'}) {
  return h('container', {grow:1}, ({cols,rows}) => {
    const lines = [];
    for (const {role,content} of messages) {
      const user = role === 'user';
      const text = (user ? 'You> ' : printable(speaker)+'> ') + printable(content);
      for (const line of text.split('\n')) {
        for (let i=0; i<=Math.max(0,line.length-1); i+=Math.max(1,cols))
          lines.push(h('text',{fg:user ? 11 : 7,h:1},line.slice(i,i+cols)));
      }
    }
    return h('column',{},...lines.slice(-Math.max(1,rows)));
  });
}

export function Prompt({onSend, busy, onCancel}) {
  const [value,setValue] = useState('');
  return h('input',{h:1, accessibleLabel:'Ask AI', placeholder:'Ask AI...', maxLength:512,
    value, readOnly:busy, onChange:event => setValue(event.value),
    onKeyCapture:event => {
      if (busy && event.key.name === 'escape') {
        event.preventDefault();
        onCancel();
      }
    },
    onActivate:event => {
      const question = event.value.trim();
      if (!busy && question) {
        setValue('');
        onSend(question);
      }
    }
  });
}

function Review({notes,page}) {
  return h('container',{grow:1},({cols,rows}) => {
    const lines = [];
    const width = Math.max(1,cols);
    for (const {id,text} of notes) {
      const line = '#' + id + ' ' + printable(text).replaceAll('\n',' ');
      for (let i=0; i<line.length; i+=width) lines.push(line.slice(i,i+width));
    }
    if (!lines.length) lines.push('No saved notes.');
    const count = Math.max(1,rows-3);
    const pages = Math.ceil(lines.length/count);
    const start = (Math.min(page,pages)-1)*count;
    return h('column',{},
      h('text',{h:1,fg:11},'Private notes '+Math.min(page,pages)+'/'+pages),
      h('text',{h:1},'/remember TEXT | /forget ID | /clear'),
      h('text',{h:1},'/memory PAGE | /chat | // for slash'),
      ...lines.slice(start,start+count).map(line=>h('text',{h:1,fg:7},line)));
  });
}

function Chat({ai}) {
  const {memory} = ai;
  const lifetime = ai.signal ?? memory?.signal;
  const ready = memory ? 'Memory on | /memory to review' : 'Enter to send';
  const [messages,show] = useState(() => {
    try { return memory?.read().messages ?? []; }
    catch { return null; }
  });
  const [status,setStatus] = useState(ready);
  const [review,setReview] = useState(null);
  const pending = useRef(null);
  const request = useRef(null);
  useEffect(() => {
    function end() {
      request.current?.abort();
      request.current = null;
      pending.current = null;
      show([]);
      setReview(null);
    }
    lifetime?.addEventListener('abort',end,{once:true});
    return () => {
      lifetime?.removeEventListener('abort',end);
      request.current?.abort();
      request.current = null;
    };
  },[lifetime]);

  // Commands are local. Never forward mistyped commands or confirmation
  // responses (which can contain private notes) to the model.
  function command(content,snapshot,confirmation) {
    const {revision,notes} = snapshot;
    if (confirmation) {
      if (content !== '/confirm') return setStatus('Cancelled');
      if (confirmation.id) {
        setStatus(memory.forget(confirmation.id) ? 'Note forgotten' : 'Note not found');
      } else {
        memory.clear(confirmation.revision);
        show([]);
        setStatus('Notes and chat cleared');
      }
      return;
    }
    const page = /^\/memory(?: ([1-9]\d*))?$/.exec(content);
    if (page) {
      setReview({notes,page:Number(page[1] ?? 1)});
      return setStatus('Local review | /chat to return');
    }
    if (content === '/chat') return setStatus(ready);
    if (content.startsWith('/remember ')) {
      if (notes.length >= 16) return setStatus('Notes full. Use /forget ID first.');
      const id = memory.remember(content.slice(10).trim());
      return setStatus('Saved note #' + id);
    }
    const forget = /^\/forget ([1-9]\d*)$/.exec(content);
    if (forget) {
      const id = Number(forget[1]);
      if (!notes.some(note => note.id === id)) return setStatus('Note not found');
      pending.current = {id};
      return setStatus('Forget #' + id + '? /confirm or /cancel');
    }
    if (content === '/clear') {
      pending.current = {revision};
      return setStatus('Clear notes + chat? /confirm or /cancel');
    }
    setStatus('Unknown command. Try /memory');
  }

  async function send(content) {
    if (request.current || lifetime?.aborted) return;
    let prior = messages;
    if (memory) {
      const confirmation = pending.current;
      pending.current = null;
      setReview(null);
      try {
        const snapshot = memory.read();
        prior = snapshot.messages;
        show(prior);
        if (confirmation || (content.startsWith('/') && !content.startsWith('//')))
          return command(content,snapshot,confirmation);
        if (content.startsWith('//')) content = content.slice(1);
      } catch {
        show(null);
        return;
      }
    }
    const job = request.current = new AbortController();
    const question = {role:'user',content};
    const input = [...prior.slice(-14),question];
    setStatus('Streaming | Esc cancels');
    show(input);
    let reply = '';
    try {
      // The memory service adds its own context and commits completed turns.
      for await (const part of ai.stream(memory ? [question] : input,{signal:job.signal})) {
        if (job.signal.aborted) return;
        reply += part;
        show([...input,{role:'assistant',content:reply}]);
      }
      if (request.current !== job) return;
      if (!reply || job.signal.aborted) throw new Error('Incomplete response');
      if (memory) show(memory.read().messages);
      setStatus(ready);
    } catch (error) {
      if (request.current === job) {
        try { show(memory ? memory.read().messages : prior); }
        catch { show(null); }
        if (error?.code === 'AGENT_DENIED') setStatus('Tool denied.');
        else if (error?.code === 'AGENT_BUSY') setStatus('Agent busy.');
        else if (ai.signal) setStatus('Stopped. Check actions before retrying.');
        else setStatus(job.signal.aborted ? 'Cancelled' : 'AI unavailable. Try again.');
      }
    } finally {
      if (request.current === job) request.current = null;
    }
  }
  if (lifetime?.aborted) return h('text',{},'Session ended.');
  return h('column',{},
    review ? h(Review,review) : h(Conversation,{messages:messages ?? []}),
    h('text',{h:1,fg:14},messages ? status : 'Memory error. Try /memory again.'),
    h(Prompt,{busy:!!request.current,onCancel:()=>request.current?.abort(),onSend:send}));
}

export function Assistant({ai}) {
  // Give each service its own component lifetime, including the input draft.
  const Session = useMemo(() => function Session() { return h(Chat,{ai}); },[ai]);
  return ai?.available ? h(Session,{}) : h('text',{},'AI is off.');
}
