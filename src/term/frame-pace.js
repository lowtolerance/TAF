import {DeliveryRate} from '../transport/delivery.js';
import {controlPort} from '../session/control-port.js';
import {diagnosticSources, presentation} from '../session/presentation.js';

// DSR has no request id. Hold the single outstanding slot even after a
// timeout so a late reply can never be attributed to a newer picture.
function terminalStatus(session, pace, clock, automatic = false) {
  let deferred = false;
  let sent, next = -Infinity, best = Infinity, budget = 256000, startup = true;
  function expire() {
    budget = Infinity; // No feedback: use passive pacing and explicit limits only.
    pace.latency = 0;
    sent = -Infinity;
  }
  const port = session[controlPort]({
    kind:'status',
    get waiting() { return sent !== undefined; },
    suspend() { if (sent !== undefined) expire(); },
    consume(seq) {
      if (sent === undefined || seq !== '\x1b[0n') return false;
      const ms = Math.max(1,clock()-sent);
      if (ms >= 1500) expire();
      else {
        best = Math.min(best,ms);
        pace.latency = pace.latency ? (3*pace.latency+ms)/4 : ms;
        if (ms > Math.max(120,best*1.5+45)) {
          startup = false;
          budget = Math.max(48000,Math.floor(budget*0.65));
        }
        else if (ms < Math.min(175,Math.max(95,best+45))) budget = Math.min(3200000,Math.ceil(budget*(startup ? 2 : 1.1)));
      }
      sent = undefined;
      // A late reply clears the unnumbered slot but is never an RTT sample.
      if (budget === Infinity) { budget = 256000; startup = true; best = Infinity; }
      return true;
    },
  });
  if (!port && automatic) return;
  if (!port) throw Error('Terminal status probe already in use');
  session.signal.addEventListener('abort',port.detach,{once:true});
  return {
    get budget() { return budget; },
    ready(now) {
      // Large frames can fill the writer on every send. Probe after drain
      // before the next frame instead of losing feedback indefinitely.
      if (deferred && !port.blocked) this.sample(now);
      if (sent === undefined || sent === -Infinity) return true;
      if (now-sent >= 1500) expire();
      return !pace.latency || now-sent <= Math.max(180,best*2+60);
    },
    sample(now) {
      if (sent !== undefined || now < next || session.closed) return;
      deferred = automatic && port.blocked;
      if (port.blocked) return;
      // A loopback reply can arrive synchronously during write().
      sent = now;
      next = now + (automatic && startup && budget < 3200000 ? 120 : 400);
      if (!port.write(Buffer.from('\x1b[5n'))) sent = undefined;
    },
  };
}

// One gate per caller. Check after the host's FPS ceiling and before rendering.
// Only the owner of the transport can issue probes or count encoded bytes.
export class FramePace {
  painted = 0;
  skipped = 0;
  latency = 0;
  #link; #clock; #heard; #bytes; #at; #last = -Infinity;
  #debt = 0;
  #pending = [];
  #delivery = new DeliveryRate();
  #before;
  #cost = 0;
  #status;
  #auto;

  static forSession(session, {statusProbes, clock = () => performance.now()} = {}) {
    if (!diagnosticSources.has(session) || session.closed || session.transferring)
      throw TypeError('Expected an open terminal session');
    if (statusProbes !== undefined && typeof statusProbes !== 'boolean' || typeof clock !== 'function')
      throw TypeError('Invalid frame pacing options');
    const output = presentation.get(session);
    const pace = new FramePace({
      get busy() { return session.closed || session.transferring || output.blocked(); },
      get frameBytes() { return output.frameBytes; },
      get queuedBytes() { return output.queuedBytes; },
      get bytesPerSecond() {
        const cap = output.linkBytesPerSecond;
        const budget = pace.#feedback()?.budget;
        return Number.isFinite(budget) ? Math.min(cap ?? Infinity,budget) : cap;
      },
    }, clock);
    if (statusProbes && output.statusCapable) pace.#status = terminalStatus(session,pace,clock);
    if (statusProbes === undefined && output.statusCapable) {
      pace.#auto = {session, active:()=>output.bitmap?.mode === 'indexed'};
    }
    return pace;
  }

  #feedback() {
    return this.#auto && !this.#auto.active() ? undefined : this.#status;
  }

  get estimatedBytesPerSecond() { return this.#delivery.estimate; }

  // A bounded visual interpolation hint. Never advance authoritative state.
  get leadMs() {
    const rate = Math.min(this.#link?.bytesPerSecond || Infinity, this.#delivery.estimate || Infinity);
    return Math.min(100, this.latency/2 + (rate > 0 ? 1000*this.#cost/rate : 0));
  }

  // One retained sample per caller-owned region, no timers or catch-up queue.
  // A revision change (e.g. resize, input, theme) forces an immediate redraw.
  region(fps) {
    if (!Number.isFinite(fps) || fps < 1 || fps > 120) throw RangeError('Invalid region FPS');
    const period = 1000/fps;
    let next, key, value;
    return (sample, revision) => {
      const now = this.#clock();
      if (next === undefined || !Object.is(key, revision) || now + 0.001 >= next) {
        value = sample(this.leadMs);
        next = next === undefined || !Object.is(key,revision) || now >= next + period
          ? now + period : next + period;
        key = revision;
      }
      return value;
    };
  }

  constructor(link, clock = () => performance.now()) {
    this.#link = link;
    this.#clock = clock;
    this.#heard = link?.heard ?? 0;
    this.#bytes = link?.frameBytes ?? link?.bytes ?? 0;
    this.#at = clock();
  }

  // Status replies are FIFO, with no identifiers. Ignore unsolicited input.
  heard() {
    if (!this.#pending.length) return;
    const sample = Math.max(0, this.#clock() - this.#pending.shift());
    if (sample >= 2000) return;
    this.latency = this.latency ? (3 * this.latency + sample) / 4 : sample;
  }

  #drain(now) {
    const limit = this.#link?.bytesPerSecond;
    const elapsed = Math.max(0, now - this.#at);
    this.#at = now;
    if (limit > 0 && Number.isFinite(limit)) {
      this.#debt = Math.max(0, this.#debt - elapsed * limit / 1000);
      return true;
    }
    this.#debt = 0;
    return false;
  }

  ready() {
    const link = this.#link, now = this.#clock();
    if (link?.heard > this.#heard) {
      const receipts = Math.min(this.#pending.length, link.heard - this.#heard);
      this.#heard = link.heard;
      for (let i = 0; i < receipts; i++) this.heard();
    }
    // Silent terminals have no ACK requirement. A terminal that stops
    // responding can recover without leaving a permanent probe backlog.
    if (now - this.#pending[0] >= 2000) {
      this.#pending.length = 0;
      this.latency = 0;
    }
    const statusReady = this.#feedback()?.ready(now) ?? true;
    this.#drain(now);
    // A few milliseconds of overlapping serialization absorb frame-size
    // jitter. Four receipts already bound a healthy link. At longer delays,
    // space them evenly instead of sending four stale pictures in a burst.
    const tolerance = (link?.bytesPerSecond ?? 0) * 0.012;
    this.#before = link?.queuedBytes;
    const rate = this.#before ? this.#delivery.budget : this.#delivery.movingBudget;
    // Predict one frame's serialization and allow a retry at least once
    // per second under passive pressure. The host's explicit cap still wins.
    const wait = rate ? Math.min(1000, 1000*this.#cost/rate) : 0;
    if (!statusReady || now - this.#last + 0.5 < wait || link?.busy || this.#debt > tolerance ||
        (this.latency > 0 && this.#pending.length >= 4) ||
        (this.latency > 150 && now - this.#last + 0.5 < this.latency / 4)) {
      this.skipped++;
      return false;
    }
    // A session can emit unrelated output between calls to the host loop.
    this.#bytes = link?.frameBytes ?? this.#bytes;
    return true;
  }

  sent() {
    const link = this.#link, now = this.#clock();
    this.painted++;
    this.#last = now;
    if (link?.probe && this.#pending.length < 4) {
      this.#pending.push(now);
      link.probe();
    }
    const bytes = link?.frameBytes ?? link?.bytes ?? 0;
    this.#delivery.record(now, this.#before, link?.queuedBytes);
    const delta = Math.max(0, bytes - this.#bytes);
    if (delta && Number.isFinite(delta)) this.#cost = this.#cost ? (3*this.#cost + delta)/4 : delta;
    if (delta > 0 && !this.#status && this.#auto?.active()) {
      this.#status = terminalStatus(this.#auto.session,this,this.#clock,true);
    }
    if (this.#drain(now) && Number.isFinite(delta)) {
      // Frame counters exclude controls. Legacy byte counters include probes.
      this.#debt += delta;
    }
    this.#bytes = bytes;
    if (delta > 0) this.#feedback()?.sample(now);
  }
}
