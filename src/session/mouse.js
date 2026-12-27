// Only the host grants a reporting protocol. Widget coordinates always refer
// to the last presented grid, regardless of the client's encoding or zoom.
export function normalizePointer(event, cols, rows, drag = false) {
  if (!event || event.kind !== 'pointer') return;
  const {col, row, revision, action, button, deltaRows, shift, alt, ctrl} = event;
  if (!Number.isInteger(col) || col < 0 || col >= cols ||
      !Number.isInteger(row) || row < 0 || row >= rows ||
      !Number.isSafeInteger(revision) || revision < 1 ||
      typeof shift !== 'boolean' || typeof alt !== 'boolean' || typeof ctrl !== 'boolean') return;
  if (action === 'wheel') {
    if (button !== null || (deltaRows !== -1 && deltaRows !== 1)) return;
  } else if (action === 'move' || action === 'cancel') {
    if (drag !== true || button !== 0 || deltaRows !== 0) return;
  } else if ((action !== 'press' && action !== 'release') ||
             ![0,1,2].includes(button) || deltaRows !== 0) return;
  return {kind:'pointer', col, row, revision, action, button, deltaRows, shift, alt, ctrl};
}

// Only reports created here enter the pointer path. A host may already use
// post({name:'pointer', ...}) for an independent application protocol.
const report = Symbol('pointer report');
const continuation = Symbol('embedded drag finish');
const isReport = input => input[report] !== undefined;
export const isPointerMove = input => input?.[report]?.action === 'move';

function tracking(sgr, mode, pixels) {
  return {
    enable:Buffer.from((sgr ? '\x1b[?1006h' : '') + (pixels ? '\x1b[?1016h' : '') + '\x1b[?' + mode + 'h'),
    disable:Buffer.from('\x1b[?' + mode + 'l' + (pixels ? '\x1b[?1016l' : '') + (sgr ? '\x1b[?1006l' : '')),
  };
}

export function mouseInput(session, {protocol, pixels, enqueue, read, transport}) {
  const sgr = protocol === 'sgr';
  const clicks = tracking(sgr,1000,pixels), motion = tracking(sgr,1002,pixels);
  let localReset = clicks.disable;
  let serial = 0, revision = 0, layout, owner, mode;

  // An application revision can recur in another dialog or after a resize.
  // Advertise a fresh session token only when a frame reaches the writer.
  function invalidate() {
    layout = undefined;
    revision = 0;
    const queue = session.queue;
    let kept = 0;
    // A dispatch yield may put the embedded release behind the move
    // that changed the hit map. Only a surviving capture may finish it.
    // Never carry it across a key, another press or an ownership change.
    let capture = owner?.controller?.drag;
    for (const item of queue) {
      if (!isReport(item)) queue[kept++] = item;
      else if (capture && item[continuation]) item[continuation](item[report],capture);
      if (!isPointerMove(item)) capture = undefined;
    }
    queue.length = kept;
  }
  function reset() {
    owner?.controller?.invalidatePointer();
    invalidate();
  }
  function pause() {
    reset();
    if (mode) {
      const {disable} = mode;
      mode = undefined;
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
  function open(signal, active, defaultDrag = false) {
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
      flush(next, {drag = defaultDrag} = {}) {
        check();
        if (!Number.isSafeInteger(next) || next < 0) throw RangeError('Invalid layout revision');
        const requested = drag === true && (sgr || (transport.cells && transport.caps?.drag !== false)) ? motion : clicks;
        if (layout !== next || mode !== requested) {
          invalidate();
          layout = next;
        }
        if (mode !== requested) {
          const previous = mode;
          mode = requested;
          // Ctrl+C can close stdio with a mode switch still queued. Once the
          // session requests motion, either tracking mode could be active.
          if (transport.setMouseReset && mode === motion && localReset === clicks.disable)
            localReset = Buffer.from('\x1b[?1002l\x1b[?1000l\x1b[?1006l' + (pixels ? '\x1b[?1016l' : ''));
          transport.setMouseReset?.(localReset);
          session.control(previous ? Buffer.concat([previous.disable,mode.enable]) : mode.enable);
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
  function receive(input,finish) {
    if (!revision || input?.revision !== revision) return;
    const event = normalizePointer(input,session.cols,session.rows,mode === motion);
    if (!event) return;
    const item = {name:'pointer',[report]:event};
    if (finish && (event.action==='release' || event.action==='cancel')) item[continuation]=finish;
    enqueue(item);
  }
  return {
    open, suspend, pause, reset,
    // Keep the live controller private. Manual loops own their own hit map.
    bind(controller) { owner.controller = controller; },
    get active() { return !!owner; },
    get revision() { return revision; },
    get drag() { return mode === motion; },
    // The embedded preview may finish a gesture only while this exact
    // immutable motion report still belongs to the active JSX surface.
    get capturedDrag() { return owner?.controller?.drag; },
    present() {
      if (layout === undefined) return;
      if (!revision) revision = ++serial;
      return revision;
    },
    // Never take a continuation callback from a wire event.
    receive:input=>receive(input),
    continueDrag:receive,
  };
}
