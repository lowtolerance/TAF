// A 40 x 15 ViewHost for the bundled, trusted demos. The TAF view loop owns
// all layout, focus, events and state. This adapter only moves cells and keys.
import {Screen} from '../../../src/term/screen.js';
import {palette} from './palette.mjs';

export function mount(run, terminal, onEnd) {
  const screen = new Screen(40, 15);
  const queue = [];
  let wake, revision, closed = false;

  function flush(stamp) {
    if (closed) return;
    revision = stamp;
    const fragment = document.createDocumentFragment();
    for (let y = 0; y < 15; y++) {
      const row = document.createElement('div');
      let last, span, text = '';
      for (let x = 0; x < 40; x++) {
        const i = y*40 + x;
        let fg = screen.fg[i] < 0 ? 7 : screen.fg[i];
        let bg = screen.bg[i] < 0 ? 0 : screen.bg[i];
        if (screen.at[i] & 32) [fg,bg] = [bg,fg];
        const cursor = screen.cursor.visible && screen.cursor.x === x && screen.cursor.y === y;
        const style = fg + ',' + bg + ',' + cursor;
        if (last !== style) {
          if (span) span.textContent = text;
          last = style;
          text = '';
          span = document.createElement('span');
          span.style.color = palette[fg];
          span.style.background = palette[bg];
          if (cursor) span.style.boxShadow = 'inset 0 -2px currentColor';
          row.append(span);
        }
        text += screen.ch[i];
      }
      span.textContent = text;
      fragment.append(row);
    }
    terminal.replaceChildren(fragment);
    terminal.dataset.frame = String(Number(terminal.dataset.frame || 0) + 1);
  }

  function read(_ms, signal) {
    if (queue.length) return Promise.resolve(queue.shift());
    if (closed) return Promise.resolve({key:{name:'escape'}});
    return new Promise(resolve => {
      const cancel = () => wake(null);
      wake = value => {
        signal?.removeEventListener('abort', cancel);
        wake = null;
        resolve(value);
      };
      signal?.addEventListener('abort', cancel, {once:true});
    });
  }
  function send(value) {
    if (closed) return;
    if (wake) wake(value);
    else if (queue.length < 64) queue.push(value);
  }
  function key(name) {
    const ch = name === 'space' ? ' ' : name;
    send({key:[...ch].length === 1 ? {name:'char',ch} : {name}});
  }
  function tap(col,row) {
    for (const action of ['press','release']) {
      send({kind:'pointer',action,col,row,button:0,revision,ctrl:false,alt:false,shift:false,deltaRows:0});
    }
  }
  const ui = {cols:40, rows:15, screen, flush, reducedMotion:true,
    openPointer: () => ({read,flush,close(){}}),
    key: async (...args) => (await read(...args))?.key};
  function stop() {
    closed = true;
    queue.length = 0;
    wake?.({key:{name:'escape'}});
  }
  run(ui).then(() => { if (!closed) onEnd(); }, error => {
    if (!closed) onEnd(error);
  });
  return {key,tap,stop};
}
