// Only the host grants a reporting protocol. Widget coordinates always refer
// to the last presented grid, regardless of the client's encoding or zoom.
export function normalizePointer(event, cols, rows) {
  if (!event || event.kind !== 'pointer') return;
  const {col, row, revision, action, button, deltaRows, shift, alt, ctrl} = event;
  if (!Number.isInteger(col) || col < 0 || col >= cols ||
      !Number.isInteger(row) || row < 0 || row >= rows ||
      !Number.isSafeInteger(revision) || revision < 1 ||
      typeof shift !== 'boolean' || typeof alt !== 'boolean' || typeof ctrl !== 'boolean') return;
  if (action === 'wheel') {
    if (button !== null || (deltaRows !== -1 && deltaRows !== 1)) return;
  } else if ((action !== 'press' && action !== 'release') ||
             ![0,1,2].includes(button) || deltaRows !== 0) return;
  return {kind:'pointer', col, row, revision, action, button, deltaRows, shift, alt, ctrl};
}

// Only reports created here enter the pointer path. A host may already use
// post({name:'pointer', ...}) for an independent application protocol.
const report = Symbol('pointer report');
const isReport = input => input[report] !== undefined;

export function mouseInput(session, {protocol, enqueue, read, transport}) {
  const sgr = protocol === 'sgr';
  const enable = Buffer.from((sgr ? '\x1b[?1006h' : '') + '\x1b[?1000h');
  const disable = Buffer.from('\x1b[?1000l' + (sgr ? '\x1b[?1006l' : ''));
  let serial = 0, revision = 0, layout, owner, enabled = false;

  // An application revision can recur in another dialog or after a resize.
  // Advertise a fresh session token only when a frame reaches the writer.
  function invalidate() {
    layout = undefined;
    revision = 0;
    const queue = session.queue;
    let kept = 0;
    for (const item of queue) if (!isReport(item)) queue[kept++] = item;
    queue.length = kept;
  }
  function reset() {
    owner?.controller?.invalidatePointer();
    invalidate();
  }
  function pause() {
    reset();
    if (enabled) {
      enabled = false;
      session.control(disable);
    }
  }
  function suspend() {
    const saved = owner;
    if (!saved) return;
    pause();
    owner = undefined;
    return () => { if (!saved.signal.aborted) owner = saved; };
  }
  function open(signal, active) {
    if (owner || session.reading || session.transferring) throw Error('Input already in use');
    const life = new AbortController();
    const cancel = AbortSignal.any([life.signal, signal]);
    const token = {signal:cancel};
    owner = token;
    const readSignals = new WeakMap();
    function check() {
      active();
      cancel.throwIfAborted();
      if (owner !== token || session.transferring) throw Error('Input already in use');
    }
    function release() {
      if (owner === token) {
        owner = undefined;
        pause();
      }
    }
    cancel.addEventListener('abort',release,{once:true});
    return Object.freeze({
      flush(next) {
        check();
        if (!Number.isSafeInteger(next) || next < 0) throw RangeError('Invalid layout revision');
        if (layout !== next) {
          invalidate();
          layout = next;
        }
        if (!enabled) {
          enabled = true;
          // A local Ctrl+C can close stdio before the session gets a chance
          // to send its reset, including with output under backpressure.
          transport.setMouseReset?.(disable);
          session.control(enable);
        }
        session.flush();
      },
      async read(ms, stop) {
        check();
        let combined = cancel;
        if (stop) {
          combined = readSignals.get(stop);
          if (!combined) {
            combined = AbortSignal.any([cancel,stop]);
            readSignals.set(stop,combined);
          }
        }
        const input = await read(ms, combined);
        if (!input) return null;
        if (!isReport(input)) return {kind:'key',key:input};
        const event = input[report];
        if (event.revision !== revision || owner !== token) return null;
        return {...event,revision:layout};
      },
      close() { life.abort(); },
    });
  }
  return {
    open, suspend, pause, reset,
    // Keep the live controller private. Manual loops own their own hit map.
    bind(controller) { owner.controller = controller; },
    get active() { return !!owner; },
    get revision() { return revision; },
    present() {
      if (layout === undefined) return;
      if (!revision) revision = ++serial;
      return revision;
    },
    receive(input) {
      if (!revision || input?.revision !== revision) return;
      const event = normalizePointer(input,session.cols,session.rows);
      if (event) enqueue({name:'pointer',[report]:event});
    },
  };
}
