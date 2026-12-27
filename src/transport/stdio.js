import { EventEmitter } from 'node:events';
import { identities, identifyClient } from '../term/registry.js';
import { makeCaps } from '../term/caps.js';

// Call only when the host owns these streams. No global process handlers.
// Redirected input/output requires an explicit profile (useful in fixtures).
export function stdioTransport({input = process.stdin, output = process.stdout, caps, interrupt = true, alternateScreen = true} = {}) {
  if (!caps && (!input.isTTY || !output.isTTY)) throw new Error('A terminal or explicit caps are required');
  // Only infer support for an interactive local terminal. A remote TERM
  // string or generic ANSI profile does not grant mouse input.
  const localMouse = /^(xterm|screen|tmux|kitty|alacritty|wezterm)(-|$)/i.test(process.env.TERM ?? '')
    || !!process.env.WT_SESSION;
  let mouseReset, keyboardReset;
  const t = Object.assign(new EventEmitter(), {
    kind:'stdio', binary:!input.isTTY, caps:caps ?? makeCaps('modern', {mouse:localMouse ? 'sgr' : 'none'}), closed:false,
    setKeyboardReset(bytes) { keyboardReset = bytes; },
    setMouseReset(bytes) { mouseReset = bytes; },
    write(bytes) { return !t.closed && output.write(bytes); },
    close,
  });
  if (!caps) {
    const client = identifyClient(process.env.TERM,process.env);
    if (client.family === 'classic') t.caps = makeCaps('ansi');
    identities.set(t.caps,client);
  }
  t.interactive = !!(input.isTTY && output.isTTY && alternateScreen);
  const wasRaw = !!input.isRaw;
  const wasFlowing = input.readableFlowing === true;
  function size() {
    t.cols = Math.min(300,Math.max(1,output.columns || 80));
    t.rows = Math.min(120,Math.max(1,output.rows || 25));
    t.emit('resize',{cols:t.cols,rows:t.rows});
  }
  function data(buf) {
    if (interrupt && input.isTTY && buf.includes(typeof buf === 'string' ? '\x03' : 3)) return close(); // Ctrl+C in a local raw TTY
    t.emit('data',buf);
  }
  function drain() { t.emit('drain'); }
  const listeners = [
    [input,'data',data], [input,'end',close], [input,'close',close], [input,'error',close],
    [output,'drain',drain], [output,'resize',size], [output,'close',close], [output,'error',close],
  ];
  function close() {
    if (t.closed) return;
    t.closed = true;
    for (const [stream,event,fn] of listeners) stream.off(event,fn);
    try {
      if (!wasFlowing) input.pause();
      if (input.isTTY && !wasRaw && !input.destroyed) input.setRawMode(false);
      if (output.isTTY && output.writable && alternateScreen) {
        if (keyboardReset) output.write(keyboardReset);
        if (mouseReset) output.write(mouseReset);
        output.write('\x1b[0m\x1b[?25h\x1b[?1049l');
      }
    } finally {
      t.emit('close');
    }
  }
  size();
  try {
    if (input.isTTY && !wasRaw) input.setRawMode(true);
    if (output.isTTY && alternateScreen) output.write('\x1b[?1049h');
    for (const [stream,event,fn] of listeners) stream.on(event,fn);
    input.resume();
    return t;
  } catch (error) {
    close();
    throw error;
  }
}
