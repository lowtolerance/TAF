import {DeliveryRate} from '../transport/delivery.js';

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
    this.#bytes = link?.bytes ?? 0;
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
    if (now - this.#last + 0.5 < wait || link?.busy || this.#debt > tolerance ||
        (this.latency > 0 && this.#pending.length >= 4) ||
        (this.latency > 150 && now - this.#last + 0.5 < this.latency / 4)) {
      this.skipped++;
      return false;
    }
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
    const bytes = link?.bytes ?? 0;
    this.#delivery.record(now, this.#before, link?.queuedBytes);
    const delta = Math.max(0, bytes - this.#bytes);
    if (delta && Number.isFinite(delta)) this.#cost = this.#cost ? (3*this.#cost + delta)/4 : delta;
    if (this.#drain(now) && Number.isFinite(delta)) {
      // Charge the actual delta, probes included. Idle time earns no credit.
      this.#debt += delta;
    }
    this.#bytes = bytes;
  }
}
