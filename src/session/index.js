import { linkBudget } from './link.js';
import { controlPort } from './control-port.js';
import { controlStrings } from '../term/apc.js';
import { keyPhases } from './key-phases.js';
import { character } from './character.js';
import { bitmapOutput } from './bitmap.js';
import { pixelRegions } from './pixel-regions.js';
import { diagnosticSources, presentation, inputHandoffs, effectClients, effectMessages } from './presentation.js';
import { plainOutput } from './plain.js';
import { isPointerMove, mouseInput } from './mouse.js';
import { createEventDecoder } from '../term/events.js';
import { byteMode } from '../modes/bytes.js';
import { Screen } from '../term/screen.js';
import { shiftable } from '../term/input.js';
import { createKeyDecoder } from '../term/decoder.js';

export class Disconnected extends Error {
  constructor(cause) { super('disconnected', {cause}); }
}

// Optional telemetry must never turn an accepted write into a disconnect.
function backlog(transport) {
  try { return transport.queuedBytes(); }
  catch { return undefined; }
}

function validSize(cols, rows) {
  return Number.isInteger(cols) && Number.isInteger(rows) &&
    cols > 0 && rows > 0 && cols <= 300 && rows <= 120;
}

// One session per connection. Byte transports own the physical display.
// A virtual host supplies validated key events and consumes detached cell grids.
export class TerminalSession {
  #transport;
  #clock;
  #decoder;
  #mouse;
  #plain;
  #mode;
  #cursorHidden = false;
  #listeners = [];
  #queue = [];
  #pending;
  #abort = new AbortController();
  #beforeClose;
  #blocked;
  #blockedAt;
  #link;
  #controls = [];
  #controlBytes = 0;
  #dirty = false;
  #closed = false;
  #maxKeys;
  #stats;
  #traffic;
  #arrivals;
  #oldest;
  #output;
  #strings;
  #protocols = new Set();

  [controlPort](protocol) {
    if (!this.#strings || this.closed || this.transferring) return;
    if ([...this.#protocols].some(p=>p.kind===protocol.kind)) return;
    this.#protocols.add(protocol);
    const write = bytes => {
      if (this.closed || this.transferring || this.#blocked !== undefined) return false;
      this.control(bytes);
      return !this.closed;
    };
    const session=this;
    return {
      write,
      get blocked() { return session.#blocked !== undefined || session.transferring; },
      get budget() { return session.#link.bitmapBytes; },
      detach:()=>this.#protocols.delete(protocol),
    };
  }

  #bitmap;
  #image;
  #images;
  #scene;
  #drawings;
  #wanted;

  constructor(transport, {clock = globalThis, maxKeys = 1024, linkBytesPerSecond, adaptiveTransport = true, diagnostics = false, beforeClose,
    onSemantics, plain = false, bitmap, scene, keyPhases:phases = false, createDecoder = createKeyDecoder,
    mouse = transport.cells || createDecoder !== createKeyDecoder ? false : transport.caps?.mouse ?? false} = {}) {
    const handoff = inputHandoffs.get(transport);
    if (handoff && !handoff.ready) throw Error('Await terminal negotiation before opening a session');
    const {cols, rows} = transport;
    if (!validSize(cols, rows)) throw new RangeError('Invalid terminal dimensions');
    if (!Number.isSafeInteger(maxKeys) || maxKeys < 1) throw new RangeError('Invalid input capacity');
    if (transport.closed) throw new Disconnected();
    if (onSemantics !== undefined && typeof onSemantics !== 'function')
      throw TypeError('Expected a semantic observer');
    if (typeof plain !== 'boolean' || (plain && transport.cells))
      throw TypeError('Plain output requires a byte transport');
    if (plain) {
      this.#plain = plainOutput();
      mouse = false;
    }
    if (typeof phases !== 'boolean' || (phases && !transport.cells))
      throw TypeError('Key phases require a cell transport');
    if (mouse === true && !transport.cells) mouse = 'sgr';
    if (mouse === 'none') mouse = false;
    if (mouse !== false && (transport.cells ? mouse !== true : !['sgr','legacy'].includes(mouse)))
      throw TypeError('Invalid session mouse protocol');
    if (mouse && !transport.cells && createDecoder !== createKeyDecoder)
      throw TypeError('Mouse reporting requires the built-in decoder');
    const enhanced = !plain && !transport.cells && transport.caps.encoding==='utf8' && createDecoder===createKeyDecoder;
    const kitty = enhanced && transport.caps.kittyKeyboard===true;
    const dimension = n=>Number.isInteger(n) && n>0 && n<=512;
    const pixels = enhanced && mouse==='sgr' && transport.caps.pixelMouse===true &&
      dimension(transport.caps.cellWidth) && dimension(transport.caps.cellHeight)
      ? {width:transport.caps.cellWidth,height:transport.caps.cellHeight} : undefined;
    if (transport.cells && linkBytesPerSecond !== undefined)
      throw TypeError('Byte budgets require a byte transport');
    if (typeof adaptiveTransport !== 'boolean') throw TypeError('Expected boolean adaptiveTransport');
    const observe = adaptiveTransport && !transport.cells && typeof transport.queuedBytes === 'function';
    const link = this.#link = linkBudget(linkBytesPerSecond, undefined, observe);
    this.#transport = transport;
    this.#clock = clock;
    this.#maxKeys = maxKeys;
    if (diagnostics) {
      this.#stats = {queueHighWater:0, overflows:0, blockedWrites:0, deferredFlushes:0,
        flushes:0, inputSamples:0, lastInputToFlushMs:0, maxInputToFlushMs:0};
      this.#arrivals = new WeakMap();
      this.#traffic = {
        get estimatedBytesPerSecond() { return link.estimate; },
        frames:0,bitmapFrames:0,bitmapReuses:0,bitmapFallbacks:0,frameBytes:0,drains:0,maxDrainMs:0,slowDrains:0};
    }
    this.#beforeClose = beforeClose;
    this.screen = new Screen(cols, rows);
    let forceReduced = false;
    const output = {
      frameBytes:0, linkBytesPerSecond,
      get queuedBytes() { return observe ? backlog(transport) : undefined; },
      statusCapable:!plain && !transport.cells && createDecoder===createKeyDecoder &&
        ['ssh','telnet'].includes(transport.kind),
      get encoding() { return transport.caps?.encoding==='cp437' ? 'cp437' : 'utf8'; },
      plain, cells:!!transport.cells,
      get color() { return plain ? 0 : transport.caps?.color ?? 'truecolor'; },
      clientReport:handoff?.report,
      dragCapable:mouse==='sgr' || (transport.cells && mouse===true && transport.caps?.drag !== false),
      get reduced() { return forceReduced || transport.reducedMotion===true; },
      set reduced(value) { forceReduced = !!value; },
      sendEffect:effectClients.has(transport) ? bytes=>{
        if (this.closed || plain || this.transferring || this.#blocked!==undefined ||
            bytes.length>link.bitmapBytes) return false;
        effectMessages.add(bytes);
        this.#send(bytes);
        return !this.closed;
      } : undefined,
      bitmapBudget:()=>link.bitmapBytes,
      graphics:() => {
        const {kittyGraphics,sixel,cellWidth,cellHeight,encoding,color,graphicsDisabled} = transport.caps ?? {};
        return {graphicsDisabled,indexedGraphics:link.bitmapBytes > 0 && transport.caps?.indexedGraphics===true,
          sixelColors:transport.caps?.sixelColors,kittyGraphics:link.bitmapBytes > 0 && kittyGraphics,sixel:link.bitmapBytes > 0 && sixel,cellWidth,cellHeight,encoding,color,plain,cells:!!transport.cells};
      },
      resetReader:plain ? () => this.#plain.clear() : undefined,
      onSemantics:plain ? items => { this.#plain.capture(items); onSemantics?.(items); } : onSemantics,
      blocked:() => this.#blocked !== undefined,
      // Full snapshots are charged by area. Classic byte clients start slow.
      quality:() => this.#blocked !== undefined ? 'blocked' : link.quality,
      motionFPS:() => link.fps(output.encoding === 'cp437' ? 20 : 30),
      fps:() => link.fps(transport.cells ? Math.max(1,Math.floor(40000/(this.cols*this.rows)))
        : transport.caps.encoding === 'cp437' ? 5 : 60),
    };
    if (mouse) {
      this.#mouse = mouseInput(this, {
        protocol:mouse, pixels, transport,
        enqueue:event => this.#push(event),
        read:(ms, signal) => this.#read(ms, signal),
      });
      output.mouse = this.#mouse;
    }
    // The host supplies the encoder and its per-caller grant. A text, plain
    // or cell session keeps no reference to either.
    if (bitmap !== undefined && typeof bitmap !== 'function' && (typeof bitmap?.present !== 'function' || typeof bitmap.release !== 'function'))
      throw TypeError('Expected a bitmap surface');
    if (bitmap && bitmap.mode !== 'text' && !plain && !transport.cells) {
      this.#bitmap = bitmapOutput(this,bitmap,output);
      output.showsBitmap = true;
    }
    // The host supplies the encoder for a client that draws by instruction.
    if (scene && !scene.frame) throw TypeError('Expected a scene');
    if (scene && !plain && !transport.cells && transport.caps.encoding !== 'cp437') {
      this.#scene = scene;
      output.showsDrawings = true;
      output.scene = scene;
    }
    // A local canvas can gain or lose its grant independently of a resize.
    // Read it again at delivery, including after a blocked output drains.
    if (transport.cells) {
      output.cellPixels = () => {
        const {caps,pixels} = transport;
        if (caps?.graphicsDisabled || output.encoding === 'cp437' ||
            (output.color !== 256 && output.color !== 'truecolor')) return;
        if (Number.isFinite(pixels?.width) && pixels.width > 0 &&
            Number.isFinite(pixels.height) && pixels.height > 0) return pixels;
      };
      Object.defineProperty(output,'showsPixels',{get:()=>!!output.cellPixels()});
    }
    this.#output = output;
    presentation.set(this,output);
    diagnosticSources.set(this,{
      transport, pointer:!mouse ? 'none' : transport.cells ? 'cells' : pixels ? 'pixel' : mouse,
      traffic:this.#traffic,
    });

    if (transport.cells) {
      if (phases) output.keyPhases=keyPhases(this.#queue);
      if (mouse) this.#listen('pointer',this.#mouse.receive);
      this.#listen('key', key => {
        // Virtual input is normalized by the host. Reject malformed events
        // without retaining unbounded data or arbitrary host object references.
        if (typeof key?.name !== 'string' || !/^[a-z][a-z0-9]{0,31}$/.test(key.name)) return this.close();
        let clean;
        if (key.name === 'char') {
          const {ch} = key;
          if (typeof ch !== 'string' || !/^.$/u.test(ch)) return this.close();
          clean=character(ch,key);
        } else if (key.name === 'tab' && key.shift === true) {
          clean={name:'backtab'};
        } else if (key.shift === true && shiftable.has(key.name)) {
          clean={name:key.name,shift:true};
        } else {
          clean=key.ctrl === true ? {name:key.name,ctrl:true} : {name:key.name};
        }
        if (key.phase!==undefined) clean=output.keyPhases?.prepare(clean,key);
        if (clean) this.#push(clean);
      });
    } else {
      const options = {encoding:transport.caps.encoding, clock};
      if (kitty) {
        const off = Buffer.from('\x1b[<u\x1b[?1004l');
        output.keyPhases = keyPhases(this.#queue,enabled=>{
          transport.setKeyboardReset?.(enabled ? off : undefined);
          this.control(enabled ? Buffer.from('\x1b[?1004h\x1b[>31u') : off);
        });
        options.keyboard = {
          get revision() { return output.keyPhases.revision; },
          receive:({key,phase},actionRevision)=>{
            if (!actionRevision || actionRevision!==output.keyPhases.revision || phase==='repeat') return;
            // Modifiers can change between press and release. Release the
            // original binding even when Shift was pressed in the meantime.
            if (phase==='release') {
              const baseKey=key.baseKey;
              if (key.ctrl && /^[a-z]$/.test(key.name)) key={name:'char',ch:key.name};
              else if (key.name==='backtab') key={name:'tab'};
              else key=key.name==='char' ? {name:'char',ch:key.ch} : {name:key.name};
              if (baseKey) key.baseKey=baseKey;
            }
            const input = output.keyPhases.prepare(key,{phase,actionRevision});
            if (input) this.#push(input);
          },
        };
      }
      this.#decoder = mouse || kitty ? createEventDecoder(event => {
        if (event.kind === 'key') this.#push(event.key);
        else if (event.kind === 'pointer') this.#mouse.receive(event);
      }, () => ({cols:this.cols, rows:this.rows, revision:this.#mouse?.revision ?? 0}),
      {...options,pixels,pointer:mouse || 'none',drag:mouse === 'sgr'}) : createDecoder(key => this.#push(key), options);
      if (!plain && (createDecoder===createKeyDecoder || this.#scene)) this.#strings=controlStrings({
        clock,keep:createDecoder!==createKeyDecoder,
        consume:seq=>{
          for (const protocol of this.#protocols) if (protocol.consume(seq)) return true;
          return false;
        },
        output:(data,expired)=>{
          if (this.closed) return;
          this.#decoder.write(data);
          if (expired) this.#decoder.expireEscape?.();
        },
        waiting:()=>[...this.#protocols].some(p=>p.waiting),
      });
      if (this.#scene) {
        scene.open({clock,changed:(ready,end) => {
          // A quiet image keeps the display. Its owner releases it.
          if (this.closed || this.transferring || (ready === undefined && output.bitmap)) return;
          if (end) this.control(end);
          // A lost picture leaves text underneath that is out of date.
          if (ready === false) this.screen.invalidate();
          this.#present();
        },text:done => { this.#wanted = done; this.#sendText(); }});
        this.#protocols.add({kind:'rbi',consume:seq => scene.consume(seq)});
      }
      this.#listen('data', data => {
        if ((typeof data !== 'string' && !(data instanceof Uint8Array)) || data.length > 65536) return this.close();
        if (this.#mode) return this.#mode.input(data);
        this.#receive(data);
      });
    }
    this.#listen('resize', ({cols, rows}) => {
      if (!validSize(cols, rows)) return this.close();
      this.#output.bitmap?.release(this);
      if (this.closed) return;
      this.#mouse?.reset();
      output.keyPhases?.reset();
      // The pending diff and image regions describe the old grid. If the
      // writer drains before the app handles resize, wait for a fresh flush
      // instead of publishing the newly cleared screen or a stale overlay.
      this.#dirty = false;
      this.#image = this.#output.image = undefined;
      this.#images = this.#output.images = undefined;
      this.#drawings = this.#output.drawings = undefined;
      const end = this.#scene?.resized();
      if (end) this.control(end);
      if (this.closed) return;
      this.screen.resize(cols, rows);
      this.#push({name:'resize'});
    });
    this.#listen('drain', () => {
      if (this.#blocked === undefined) return;
      this.#clock.clearTimeout(this.#blocked);
      const elapsed = performance.now() - this.#blockedAt;
      // A standalone page acknowledges after a canvas paint. It already
      // limits work to one frame in flight. Delayed browser callbacks say
      // nothing about link capacity and could lock a local game at 3 FPS.
      if (!output.localCanvas) link.drain(elapsed, link.adaptive ? backlog(transport) : undefined);
      if (this.#traffic) {
        const stats = this.#traffic;
        stats.drains++;
        if (elapsed >= 80) stats.slowDrains++;
        stats.maxDrainMs = Math.max(stats.maxDrainMs,Math.round(elapsed));
      }
      this.#blocked = undefined;
      if (this.#controlBytes) {
        const controls = Buffer.concat(this.#controls, this.#controlBytes);
        this.#controls.length = this.#controlBytes = 0;
        this.#send(controls);
        if (this.closed || this.#blocked !== undefined) return;
      }
      if (this.#mode) this.#mode.resume();
      else if (this.#dirty) this.#present();
      if (this.#wanted) this.#sendText();
      if (!this.closed && !output.blocked()) {
        const wake = output.afterDrain;
        output.afterDrain = undefined;
        wake?.();
      }
    });
    this.#listen('close', () => this.#finish());
    if (handoff) this.#decoder = handoff.claim(this.#decoder);
  }

  get diagnostics() { return this.#stats && {...this.#stats, queueDepth:this.#queue.length}; }

  #deliver(key) {
    if (key) this.#output.debug?.input(key.kind==='pointer' ? key.action : key.name);
    if (key) this.#plain?.input();
    if (this.#stats && key) {
      this.#oldest ??= this.#arrivals.get(key) ?? performance.now();
      this.#arrivals.delete(key);
    }
    return key;
  }

  get cols() { return this.screen.cols; }
  get rows() { return this.screen.rows; }
  get closed() { return this.#closed; }
  get signal() { return this.#abort.signal; }
  get reading() { return !!this.#pending; }
  get transferring() { return !!this.#mode; }

  // Trusted host events never arrive through the virtual-key wire decoder.
  // Keep the legacy queue available for synchronous inspection and typeahead.
  get queue() { return this.#queue; }
  post(event) {
    if (!this.transferring) this.#push(event);
  }

  // Host-only output outside the grid (bell, status notice, browser action).
  // Drain earlier controls before a new frame or the first transfer bytes.
  control(bytes) {
    if (this.closed || this.transferring || this.#transport.cells) return;
    if (!(bytes instanceof Uint8Array)) throw new TypeError('Expected control bytes');
    if (!bytes.length) return;
    if (this.#controls.length >= 256 || this.#controlBytes + bytes.length > 65536) {
      return this.close(new Error('Control output limit exceeded'));
    }
    if (this.#blocked === undefined) return this.#send(bytes);
    this.#controls.push(Buffer.from(bytes));
    this.#controlBytes += bytes.length;
  }

  #listen(name, fn) {
    this.#transport.on(name, fn);
    this.#listeners.push([name, fn]);
  }

  // Keep burst input compact until the reader has room. Never schedule a
  // timer per chunk or create an unbounded second queue of decoded keys.
  #burst = [];
  #buffered = 0;

  #overflow() {
    this.#output.debug?.pressure('overflows');
    if (this.#stats) this.#stats.overflows++;
    return this.close();
  }

  #decode(data) {
    if (this.#strings) this.#strings.input(data);
    else this.#decoder.write(data);
    if (this.closed) this.#decoder.reset();
  }

  #receive(data) {
    if (!data.length) return;
    // Preserve small, explicitly constrained queues and ordinary typing.
    if (this.#maxKeys < 1024 || (!this.#buffered && data.length + this.#queue.length <= 768))
      return this.#decode(data);
    const size = typeof data === 'string' ? Buffer.byteLength(data) : data.length;
    if (this.#buffered + size > 16384) return this.#overflow();
    // A terminal can fragment a single paste into many tiny writes.
    if (this.#burst.length >= 256) {
      const strings = typeof this.#burst[0] === 'string';
      if (!this.#burst.every(chunk => (typeof chunk === 'string') === strings))
        return this.#overflow();
      this.#burst = [strings ? this.#burst.join('') : Buffer.concat(this.#burst)];
    }
    this.#burst.push(typeof data === 'string' ? data : Buffer.from(data));
    this.#buffered += size;
    this.#drainInput();
  }

  #drainInput() {
    while (!this.closed && this.#burst.length && this.#queue.length <= 512) {
      const data = this.#burst[0];
      let n = Math.min(data.length, 256);
      if (typeof data === 'string' && n < data.length &&
          /[\uD800-\uDBFF]/.test(data[n-1])) n--;
      const part = data.slice(0,n);
      if (n === data.length) this.#burst.shift();
      else this.#burst[0] = data.slice(n);
      this.#buffered -= typeof part === 'string' ? Buffer.byteLength(part) : n;
      this.#decode(part);
    }
  }

  #push(key) {
    if (this.closed) return;
    if (this.#plain && key.name === 'l' && key.ctrl === true) {
      this.#plain.repeat();
      return this.flush();
    }
    if (this.#pending) return this.#pending.resolve(this.#deliver(key));
    if (key.name === 'resize' && this.#queue.at(-1)?.name === 'resize') return;
    // Keep the first and latest contiguous moves so an out-and-back gesture
    // still moves. At capacity, discrete events take priority over samples.
    if (isPointerMove(key)) {
      if (isPointerMove(this.#queue.at(-1)) && isPointerMove(this.#queue.at(-2))) this.#queue.pop();
      else if (this.#queue.length >= this.#maxKeys) return;
    } else if (this.#queue.length >= this.#maxKeys) {
      const move = this.#queue.findIndex(isPointerMove);
      if (move >= 0) this.#queue.splice(move,1);
    }
    if (this.#queue.length >= this.#maxKeys) {
      return this.#overflow();
    }
    if (this.#stats) {
      this.#stats.queueHighWater = Math.max(this.#stats.queueHighWater, this.#queue.length+1);
      this.#arrivals.set(key, performance.now());
    }
    this.#queue.push(key);
    this.#output.debug?.queue(this.#queue.length);
  }

  // One active reader. Timeout, cancellation, data and close settle the same
  // waiter and synchronously release it before another input can arrive.
  key(ms, signal) {
    if (!this.closed && this.#mouse?.active) return Promise.reject(new Error('Input already in use'));
    return this.#read(ms, signal);
  }

  #read(ms, signal) {
    if (this.closed) return Promise.reject(new Disconnected());
    if (signal?.aborted) return Promise.reject(signal.reason);
    if (this.reading || this.transferring) return Promise.reject(new Error('Input already in use'));
    if (ms !== undefined && (!Number.isInteger(ms) || ms < 0 || ms > 0x7fffffff)) {
      return Promise.reject(new RangeError('Invalid input timeout'));
    }
    if (this.#buffered && this.#queue.length <= 256) this.#drainInput();
    if (this.closed) return Promise.reject(new Disconnected());
    if (this.#queue.length) return Promise.resolve(this.#deliver(this.#queue.shift()));
    // Preview time may stop. Only input waits and view paints follow it.
    // The transport's blocked-write safety timeout stays on the host clock.
    const clock = this.#output.viewClock ?? this.#clock;
    return new Promise((resolve,reject) => {
      let timer;
      const cancel = () => finish(reject, signal.reason);
      const finish = (settle, value) => {
        this.#pending = undefined;
        if (timer !== undefined) clock.clearTimeout(timer);
        signal?.removeEventListener('abort',cancel);
        settle(value);
      };
      this.#pending = {resolve: key => finish(resolve,key), reject: err => finish(reject,err)};
      if (ms !== undefined) timer = clock.setTimeout(() => finish(resolve,null), ms);
      signal?.addEventListener('abort',cancel,{once:true});
    });
  }

  // Hosts grant these capabilities explicitly. Application views have no
  // access to the underlying transport, transfer IO or any mirror.
  binary(run) { return this.#transfer(false,run); }
  raw(run, {backspace,observe} = {}) { return this.#transfer(true,run,backspace,observe); }

  #acquire(raw,backspace,observe) {
    if (this.closed) throw new Disconnected();
    if (this.reading || this.transferring) throw new Error('Input already in use');
    const t = this.#transport;
    if (t.cells || (!raw && t.binary === false)) throw new Error('Unsupported transfer mode');
    const mode = byteMode({
      raw, backspace, observe, encoding:t.caps.encoding, signal:this.signal,
      blocked:() => this.#blocked !== undefined, send:buf => this.#send(buf), close:err => this.close(err),
    });
    for (const protocol of this.#protocols) protocol.suspend?.();
    // Queue the reset ahead of all raw/binary output, including a blocked writer.
    this.#output.bitmap?.release(this);
    this.#endScene();
    this.#output.keyPhases?.open();
    this.#image = undefined;
    this.#mouse?.pause();
    this.#plain?.clear();
    this.signal.throwIfAborted();
    this.#mode = mode;
    // A completed raw handoff hides the cursor again, even without a redraw.
    if (raw) this.#cursorHidden = true;
    this.#strings?.reset();
    this.#decoder.reset();
    const resize = this.#queue.some(k => k.name === 'resize');
    this.#burst.length = this.#buffered = 0;
    this.#queue.length = 0;
    if (resize) this.#queue.push({name:'resize'});
    this.#dirty = false;
    this.#oldest = undefined;
    return this.#mode;
  }

  #release() {
    this.#mode = undefined;
    this.#decoder.reset();
    this.screen.invalidate();
    if (!this.closed) for (const protocol of this.#protocols) protocol.resume?.();
  }

  async #transfer(raw,run,backspace,observe) {
    if (typeof run !== 'function') throw new TypeError('Invalid transfer handler');
    const mode = this.#acquire(raw,backspace,observe);
    try { return await mode.run(run); }
    finally { this.#release(); }
  }

  // For callback-driven byte sources. Close synchronously when writable.
  // After backpressure, await close() before starting another operation.
  openRaw(onInput, {backspace,observe} = {}) {
    if (typeof onInput !== 'function') throw new TypeError('Invalid raw input handler');
    const mode = this.#acquire(true,backspace,observe);
    const release = () => {
      this.signal.removeEventListener('abort',release);
      if (this.#mode === mode) this.#release();
    };
    this.signal.addEventListener('abort',release,{once:true});
    let io;
    try {
      io = mode.open();
      io.onData(onInput);
    } catch (error) {
      release();
      throw error;
    }
    let ending, finishing = false;
    return Object.freeze({
      write:io.write, signal:io.signal,
      close:() => {
        if (finishing || this.#mode !== mode || this.closed) return ending;
        finishing = true;
        try {
          const remaining = mode.finish();
          if (remaining) ending = remaining.finally(release);
          else release();
        } catch (error) {
          release();
          throw error;
        }
        return ending;
      },
    });
  }

  flush() {
    // A view leaves at most one image for exactly this flush. Any other
    // frame on the session, such as a dialog, replaces it with text.
    this.#image = this.#output.image;
    this.#output.image = undefined;
    this.#images = this.#output.images;
    this.#output.images = undefined;
    this.#drawings = this.#output.drawings;
    this.#output.drawings = undefined;
    this.#present();
  }

  // Answer a request for the text behind a picture.
  #sendText() {
    if (this.closed || this.transferring) this.#wanted = undefined;
    if (!this.#wanted || this.#blocked !== undefined) return;
    const done = this.#wanted;
    this.#wanted = undefined;
    this.#send(done(this.screen,this.#transport.caps));
  }

  // Remove the picture before text, a transfer or a goodbye.
  #endScene(next) {
    const end = this.#scene?.close(next);
    if (!end) return;
    this.screen.invalidate();
    this.control(end);
  }

  #present() {
    if (this.closed || this.transferring) return;
    // Clear an exclusive image before re-diffing text, including on drain.
    if (this.#output.bitmap && !this.#image) {
      this.#output.bitmap.release(this);
      if (this.closed) return;
    }
    // Do not advance the front buffer while blocked. Re-diff just the latest
    // state on drain instead of queuing an unbounded sequence of deltas.
    if (this.#blocked !== undefined) {
      this.#output.debug?.pressure('deferredFlushes');
      if (this.#stats) this.#stats.deferredFlushes++;
      this.#dirty = true;
      return;
    }
    let shown = false;
    if (this.#image) {
      const image = this.#image;
      this.#image = undefined;
      const before = this.#traffic?.bitmapFrames;
      const result = this.#bitmap?.(image);
      if (this.closed) return;
      if (result === undefined && this.#blocked !== undefined) this.#image = image;
      shown = result === true;
      if (this.#traffic) {
        if (shown && before === this.#traffic.bitmapFrames) this.#traffic.bitmapReuses++;
        if (result === false) this.#traffic.bitmapFallbacks++;
      }
      if (shown) this.#cursorHidden = true;
      // A rejected image falls back to text. Its cleanup can fill the writer.
      else if (this.#blocked !== undefined) {
        this.#dirty = true;
        return;
      }
    }
    if (this.#stats) {
      const stats = this.#stats;
      stats.flushes++;
      if (this.#oldest !== undefined) {
        stats.inputSamples++;
        stats.lastInputToFlushMs = performance.now() - this.#oldest;
        stats.maxInputToFlushMs = Math.max(stats.maxInputToFlushMs, stats.lastInputToFlushMs);
        this.#oldest = undefined;
      }
    }
    this.#dirty = false;
    const t = this.#transport;
    const s = this.screen;
    this.#output.debug?.frame(s);
    const revision = this.#mouse?.present();
    if (!t.cells) this.#output.keyPhases?.present();
    if (shown) return;
    let output;
    if (this.#plain) {
      const text = this.#plain.flush();
      if (!text) return;
      output = t.caps.encode(text.replaceAll('\n','\r\n')+'\r\n');
    } else if (t.cells) {
      output = {...s.snapshot(), cursor:{...s.cursor}};
      const token=this.#output.keyPhases?.present();
      if (token) output.actionRevision=token;
      if (revision) output.pointerRevision = revision;
      if (revision && this.#mouse.drag) output.pointerDrag = true;
      const pixels = this.#images?.length && this.#output.cellPixels();
      if (pixels) output.images = pixelRegions(this.#images,s,pixels);
    } else {
      const drawn = this.#scene?.frame(s,this.#drawings);
      if (drawn) {
        this.#cursorHidden = true;
        if (drawn.length) this.#send(drawn,true);
        return;
      }
      if (drawn === false) this.#endScene('resting');
      // A full text redraw clears the display, and any picture still on its way.
      else if (this.#scene && s.needsClear) this.#endScene();
      if (this.closed) return;
      if (this.#blocked !== undefined) { this.#dirty = true; return; }
      const text = s.render(t.caps);
      if (text) {
        output = t.caps.encode(text);
        this.#cursorHidden = !s.cursor.visible;
        this.#send(output,true);
      }
      if (this.#scene && !this.closed && this.#blocked === undefined && !this.#output.bitmap) {
        const offer = this.#scene.offer(s);
        if (offer) this.#send(offer);
      }
      return;
    }
    this.#send(output,true);
  }

  // Host-only. An encoded frame is either accepted now or dropped entirely.
  // A false transport write accepts these bytes and blocks subsequent frames.
  get bitmapReady() {
    const t = this.#transport;
    return !this.closed && !this.transferring && !this.#plain && !t.cells &&
      !t.caps.graphicsDisabled && t.caps.encoding !== 'cp437' && t.caps.color !== 16 && this.#link.bitmapBytes > 0 && this.#blocked === undefined;
  }

  tryBitmap(bytes) {
    // Keep the 1 MiB payload allowance plus the original cursor/control envelope.
    if (!(bytes instanceof Uint8Array) || !bytes.length || bytes.length > 1024*1024 + 128 ||
        bytes.length > this.#link.bitmapBytes || !this.bitmapReady) return false;
    // An image owns the display for now. Put the text it expects underneath first.
    if (this.#scene) {
      const {needsClear} = this.screen;
      this.#endScene('resting');
      if (!this.closed && !needsClear && this.screen.needsClear) this.#present();
      if (this.closed || this.#blocked !== undefined) return false;
    }
    this.#send(bytes,'bitmap');
    return !this.closed;
  }

  #send(output,frame=false) {
    try {
      this.#output.debug?.write(output);
      const before = this.#link.adaptive ? backlog(this.#transport) : undefined;
      const blocked = this.#transport.write(output) === false;
      if (this.#link.adaptive) this.#link.record(before, backlog(this.#transport));
      if (frame) {
        this.#output.frameBytes += output.byteLength ?? 0;
        this.#link.frame(output.byteLength,!blocked);
        if (this.#traffic) {
          this.#traffic.frames++;
          this.#traffic.frameBytes += output.byteLength ?? 0;
          if (frame === 'bitmap') this.#traffic.bitmapFrames++;
        }
      }
      if (blocked && !this.closed) {
        this.#blockedAt = performance.now();
        this.#output.debug?.pressure('blockedWrites');
        if (this.#stats) this.#stats.blockedWrites++;
        this.#blocked = this.#clock.setTimeout(() => this.close(), 5000);
      }
    } catch (error) {
      this.#output.debug?.fault('write');
      // This may be a drain callback outside the app's call stack. Report the
      // failure through the same cancellation and read path as a line drop.
      this.#disconnect(error);
    }
  }

  #finish(cause) {
    if (this.closed) return;
    this.#closed = true;
    if (this.#output.bitmap) this.#output.bitmap = undefined;
    this.#image = this.#output.image = undefined;
    this.#images = this.#output.images = undefined;
    this.#drawings = this.#output.drawings = undefined;
    this.#scene?.close('off');
    this.#output.debug?.shutdown();
    for (const [name,fn] of this.#listeners) this.#transport.off(name,fn);
    this.#listeners.length = 0;
    this.#strings?.reset();
    this.#decoder?.reset();
    this.#plain?.clear();
    if (this.#blocked !== undefined) this.#clock.clearTimeout(this.#blocked);
    this.#controls.length = this.#controlBytes = 0;
    this.#burst.length = this.#buffered = 0;
    this.#queue.length = 0;
    try {
      this.#beforeClose?.(); // capture the return location before app unwinding
    } finally {
      const error = new Disconnected(cause);
      this.#pending?.reject(error);
      this.#abort.abort(error);
    }
  }

  // A write failure must never retry terminal controls on the broken writer.
  #disconnect(cause) {
    if (this.closed) return;
    try { this.#finish(cause); }
    finally { if (!this.#transport.closed) this.#transport.close(); }
  }

  close(cause) {
    if (this.closed) return;
    if (!this.#transport.closed && !this.transferring && this.#blocked === undefined) {
      this.#output.bitmap?.release(this);
      this.#endScene();
      if (this.closed) return;
      this.#output.keyPhases?.open();
      this.#mouse?.pause();
      // stdio restores its own cursor when leaving the alternate screen.
      if (this.#cursorHidden && this.#transport.kind !== 'stdio') {
        this.#cursorHidden = false;
        this.control(Buffer.from('\x1b[?25h'));
      }
    }
    this.#disconnect(cause);
  }
}
