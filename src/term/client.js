// Work out what a caller's terminal can do by asking it. Call this once per
// connection, before creating its TerminalSession. The name-based profile from
// the transport stays in force for anything the terminal does not answer.
import { PROFILES, makeCaps } from './caps.js';

// Report from row 2. Row 1 replies look exactly like F3 with a modifier.
const ROW = '\x1b[2;1H', CURSOR = '\x1b[6n', ERASE = '\x1b[2;1H\x1b[K';
// Every terminal in use answers a cursor report, and replies arrive in order.
// It ends each round without waiting for queries the terminal ignored.
// The two bytes of a UTF-8 é cover one column, or two on a single-byte client.
const FIRST = Buffer.from('\x1b[c' + ROW + 'é' + CURSOR + ERASE);
const CTERM = Buffer.from('\x1b[<c' + ROW + CURSOR);
// Only for terminals that identified themselves: a classic client could print these.
const MODERN = Buffer.from(ROW + '\x1b[>0q\x1b[?1006$p\x1b[38;2;1;2;3m\x1bP$qm\x1b\\\x1b[0m' + ROW + CURSOR + ERASE);

const REPLY = /\x1b\[([?=<])([\d;]*)c|\x1b\[2;(\d+)R|\x1b\[\?1006;(\d)\$y|\x1bP([^\x1b]{0,256})\x1b\\/g;
const TRUECOLOR = /^(kitty|iterm2|wezterm|ghostty|foot|contour|xterm\.js)\b/i;
const MAX_HELD = 4096;

const CHOICES = {
  encoding:['utf8','cp437'], color:[16,256,'truecolor'], blocks:['half','quadrant','sextant'],
  sixel:[true,false], mouse:['none','sgr','legacy'],
};

function checked(choices) {
  if (!choices || typeof choices !== 'object') throw TypeError('Invalid client choices');
  const known = {};
  for (const [key,value] of Object.entries(choices)) {
    if (value === undefined) continue;
    if (!Object.hasOwn(CHOICES,key) || !CHOICES[key].includes(value))
      throw RangeError(`Invalid client choice "${key}"`);
    known[key] = value;
  }
  return known;
}

/** Complete a profile, applying a caller's saved choices over it. */
export function clientCaps(caps, choices = {}) {
  const {encode, decode, ...known} = caps;
  const next = {...known, ...checked(choices)};
  const utf8 = next.encoding === 'utf8';
  if (next.encoding !== caps.encoding) {
    // These two belong to the encoding family, not to the individual client.
    next.name = utf8 ? 'modern' : 'ansi';
    next.boldBright = next.avoidLastCell = !utf8;
  }
  // CP437 has half blocks only.
  next.blocks = utf8 ? next.blocks ?? 'quadrant' : 'half';
  next.sixel ??= false;
  return makeCaps(Object.hasOwn(PROFILES,next.name) ? next.name : utf8 ? 'modern' : 'ansi', next);
}

export async function detectClient(transport, {choices = {}, timeoutMs = 1000, clock = globalThis} = {}) {
  if (transport.cells || !transport.caps) throw TypeError('Expected a byte transport');
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 5000) throw RangeError('Invalid detection timeout');
  checked(choices);
  const found = {};
  let held = '', text = false, blocked = false, round, wake;

  function reply(all, prefix, params, col, mode, string) {
    const values = params?.split(';').map(Number);
    if (prefix === '=') {
      if (params.startsWith('67;84;101;114;109;')) // "CTerm"
        found.client = {name:'SyncTERM', version:values.slice(5).join('.')};
    } else if (prefix === '?') {
      found.identified = true;
      if (values.slice(1).includes(4)) found.sixel = true;
    } else if (prefix === '<') {
      if (values[0] !== 0) return all;
      if (values.includes(4)) found.sixel = true;
      if (values.includes(6)) found.color = 'truecolor';
      if (values.includes(7)) found.mouse = 'sgr';
    } else if (mode !== undefined) {
      if (mode === '1' || mode === '2') found.mouse = 'sgr';
    } else if (string !== undefined) {
      const name = /^>\|([ -~]{1,64})$/.exec(string)?.[1];
      if (name) {
        const [,title,version] = /^(.*?)(?:[ (]+v?(\d[^ )]*)\)?)?$/.exec(name);
        found.client = {name:title, version};
        if (TRUECOLOR.test(name)) found.color = 'truecolor';
      } else if (/38[:;]2[:;]+1[:;]2[:;]3(?!\d)/.test(string)) found.color = 'truecolor';
    } else if (round) {
      round(Number(col));
    }
    return '';
  }
  function data(chunk) {
    text = typeof chunk === 'string';
    // latin1 keeps one character per byte, so typed UTF-8 or CP437 survives.
    held += text ? chunk : Buffer.from(chunk).toString('latin1');
    held = held.replace(REPLY,reply);
    if (held.length > MAX_HELD) transport.close();
  }
  function drain() { blocked = false; wake?.(); }
  function detach() {
    transport.off('data',data);
    transport.off('drain',drain);
    transport.off('close',close);
    transport.off('newListener',handoff);
  }
  function close() { held = ''; detach(); round?.(); wake?.(); }
  // Keep what the caller typed, and swallow late replies, until the session
  // starts listening. It then gets the typing as its first input.
  function handoff(event, listener) {
    if (event !== 'data' || listener === data) return;
    detach();
    const typed = text ? held : Buffer.from(held,'latin1');
    held = '';
    if (typed.length) queueMicrotask(() => { if (!transport.closed) transport.emit('data',typed); });
  }
  function wait(start, ms) {
    return new Promise(resolve => {
      const timer = clock.setTimeout(() => resolve(),ms);
      start(value => { clock.clearTimeout(timer); resolve(value); });
    });
  }
  async function writable() {
    if (!blocked || transport.closed) return;
    await wait(done => { wake = done; },5000);
    wake = undefined;
    if (blocked && !transport.closed) transport.close();
  }
  async function ask(bytes) {
    await writable();
    if (transport.closed) return;
    const col = await wait(done => {
      round = done;
      try { if (transport.write(bytes) === false) blocked = true; }
      catch { transport.close(); }
    },timeoutMs);
    round = undefined;
    return col;
  }

  if (!transport.closed && transport.caps.term !== 'dumb') {
    transport.on('data',data);
    transport.on('drain',drain);
    transport.on('close',close);
    transport.on('newListener',handoff);
    const col = await ask(FIRST);
    if (col === 2) found.encoding = 'utf8';
    if (col === 3) found.encoding = 'cp437';
    // A terminal that never finished the first round gets no more questions.
    if (col !== undefined) {
      if (found.client) await ask(CTERM);
      else if (found.identified) await ask(MODERN);
    }
    await writable();
  }
  const {client, identified, ...answers} = found;
  const caps = clientCaps(clientCaps(transport.caps,answers),choices);
  if (client) caps.client = client;
  transport.caps = caps;
  return caps;
}
