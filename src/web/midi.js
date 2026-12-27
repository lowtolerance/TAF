import {createMidiInput} from '../services/midi.js';

// Some hosts share an input object between mounts. Keep subscriptions local
// and close only a port we opened, after its final subscriber has left.
const leases = new WeakMap();
function acquire(input) {
  let entry = leases.get(input);
  if (!entry) {
    const owned = input.connection !== 'open';
    entry = {count:0,ready:Promise.resolve().then(() => {
      if (!owned || !entry.count) return;
      entry.opened = true;
      return input.open();
    })};
    leases.set(input,entry);
  }
  entry.count++;
  return entry.ready;
}
function relinquish(input) {
  const entry = leases.get(input);
  if (--entry.count) return;
  entry.ready.then(() => {
    if (entry.count) return;
    leases.delete(input);
    if (entry.opened) return input.close();
  },() => leases.delete(input)).catch(()=>{});
}

/** Create one optional page backend. Only start() may request permission. */
export function createPageMidi({navigator = globalThis.navigator, document = globalThis.document, signal} = {}) {
  const window = document?.defaultView, host = createMidiInput(), devices = new Map();
  const supported = !!window && typeof navigator?.requestMIDIAccess === 'function' &&
    typeof navigator.userActivation?.isActive === 'boolean';
  let closed = false, blurred = false, access, opening, attempt;

  function detach(input) {
    const binding = devices.get(input);
    if (!binding) return;
    devices.delete(input);
    if (binding.read) input.removeEventListener('midimessage',binding.read);
    relinquish(input);
    binding.port?.disconnect();
  }
  async function attach(input) {
    const binding = {};
    devices.set(input,binding);
    try {
      await acquire(input);
      if (devices.get(input) !== binding) return;
      const port = host.connect();
      // A subscriber can stop the session from inside its connect handler.
      if (devices.get(input) !== binding) return port.disconnect();
      binding.port = port;
      binding.read = event => {
        if (!blurred && !document.hidden && devices.get(input) === binding) port.receive(event.data);
      };
      input.addEventListener('midimessage',binding.read);
    } catch {
      if (devices.get(input) === binding) detach(input);
    }
  }
  async function sync() {
    if (!access) return;
    const current = new Set(), pending = [];
    access.inputs.forEach(input => {
      if (input.state === 'connected') current.add(input);
    });
    for (const input of devices.keys()) if (!current.has(input)) detach(input);
    for (const input of current) if (access && !devices.has(input)) pending.push(attach(input));
    await Promise.all(pending);
  }

  function changed() {
    const token = attempt;
    sync().catch(() => { if (token === attempt) stop(); });
  }
  function blur() { blurred = true; host.release(); }
  function focus() { blurred = false; }
  function visibility() { if (document.hidden) host.release(); }
  function stop() {
    if (attempt) window.removeEventListener('pagehide',stop);
    attempt = opening = undefined;
    if (!access) return;
    access.removeEventListener('statechange',changed);
    access = undefined;
    window.removeEventListener('blur',blur);
    window.removeEventListener('focus',focus);
    document.removeEventListener('visibilitychange',visibility);
    for (const input of devices.keys()) detach(input);
  }
  function close() {
    if (closed) return;
    closed = true;
    signal?.removeEventListener('abort',close);
    stop();
    host.close();
  }
  async function enable(token) {
    try {
      const granted = await navigator.requestMIDIAccess({sysex:false});
      if (token !== attempt || document.hidden || granted.sysexEnabled) return false;
      access = granted;
      blurred = document.hasFocus?.() === false;
      window.addEventListener('blur',blur);
      window.addEventListener('focus',focus);
      document.addEventListener('visibilitychange',visibility);
      access.addEventListener('statechange',changed);
      await sync();
      return token === attempt;
    } catch {
      if (token === attempt) stop();
      return false;
    }
  }
  function start(event) {
    if (closed || !supported || document.hidden || event?.isTrusted !== true ||
        (event.type !== 'click' && (event.type !== 'keydown' || event.repeat)) ||
        navigator.userActivation.isActive !== true) return Promise.resolve(false);
    if (opening) return opening;
    if (access) return Promise.resolve(true);
    const token = attempt = {};
    // A permission request can outlive the page that initiated it.
    window.addEventListener('pagehide',stop);
    const pending = enable(token).finally(() => {
      if (opening === pending) opening = undefined;
      if (attempt === token && !access) stop();
    });
    opening = pending;
    return pending;
  }

  if (signal?.aborted) close();
  else signal?.addEventListener('abort',close,{once:true});
  return Object.freeze({
    service:host.service,supported,start,stop,close,
    get running() { return !!access; },
  });
}
