// One gate per caller. Check after the host's FPS ceiling and before rendering.
// Only the owner of the transport can issue probes or count encoded bytes.
export class FramePace {
  painted = 0;
  skipped = 0;
  latency = 0;
  #link; #clock; #heard; #bytes; #at; #last = -Infinity;
  #debt = 0;
  #pending = [];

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
    if (link?.busy || this.#debt > tolerance ||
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
    if (this.#drain(now) && Number.isFinite(bytes)) {
      // Charge the actual delta, probes included. Idle time earns no credit.
      this.#debt += Math.max(0, bytes - this.#bytes);
    }
    this.#bytes = bytes;
  }
}
