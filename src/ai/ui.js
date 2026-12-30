import {createElement as h, useEffect, useRef, useState} from '@lowtolerance/taf/ui';

// Keep model output in printable cells, even on a legacy terminal.
const printable = value => value.replace(/[^ -~\n]/gu, '?');

export function Conversation({messages}) {
  return h('container', {grow:1}, ({cols,rows}) => {
    const lines = [];
    for (const {role,content} of messages) {
      const user = role === 'user';
      const text = (user ? 'You> ' : 'AI> ') + printable(content);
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

function Chat({ai}) {
  const [messages,show] = useState([]);
  const [status,setStatus] = useState('Enter to send');
  const history = useRef([]);
  const request = useRef(null);
  useEffect(() => () => {
    request.current?.abort();
    request.current = null;
  },[]);
  async function send(content) {
    if (request.current) return;
    const job = request.current = new AbortController();
    const input = [...history.current.slice(-14),{role:'user',content}];
    setStatus('Streaming | Esc cancels');
    show(input);
    let reply = '';
    try {
      for await (const part of ai.stream(input,{signal:job.signal})) {
        if (job.signal.aborted) return;
        reply += part;
        show([...input,{role:'assistant',content:reply}]);
      }
      if (!reply) throw new Error('Empty response');
      history.current = [...input,{role:'assistant',content:reply}];
      setStatus('Enter to send');
    } catch {
      if (request.current === job) {
        show(history.current);
        setStatus(job.signal.aborted ? 'Cancelled' : 'AI unavailable. Try again.');
      }
    } finally {
      if (request.current === job) request.current = null;
    }
  }
  return h('column',{},
    h(Conversation,{messages}),
    h('text',{h:1,fg:14},status),
    h(Prompt,{busy:!!request.current,onCancel:()=>request.current?.abort(),onSend:send}));
}

export function Assistant({ai}) {
  return ai?.available ? h(Chat,{ai}) : h('text',{},'AI is off.');
}
