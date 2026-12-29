// Passive, per-writer service rate. Only a queue that stayed nonempty
// supplies a useful interval. An empty queue could simply mean a quiet app.
// Sample immediately before each write, then remember the accepted backlog.
export class DeliveryRate {
  #at;
  #before = 0;
  #duration = 0;
  #delivered = 0;
  #clean = 0;
  #recovering = 0;
  #recovered = 0;
  #rate = 0;

  get estimate() { return this.#rate; }
  // Recovery tests a larger budget without inventing a new measurement.
  get budget() { return Math.ceil(this.#rate * 1.5 ** this.#recovered); }

  // On a blocked stream the next write might be long after drain. End
  // the interval at the drain signal while its duration is still known.
  drain(ms, remaining) {
    if (ms >= 120 && valid(remaining) && this.#before > remaining) {
      this.#duration += ms;
      this.#delivered += this.#before - remaining;
      this.#update();
    }
    this.#at = undefined;
  }

  record(now, before, after) {
    const ms = now - this.#at;
    const previous = this.#before;
    this.#at = now;
    this.#before = valid(after) ? after : 0;
    if (!valid(before) || !valid(after) || !(ms >= 0 && ms <= 1500) || before > previous) {
      if (!valid(before) || !valid(after)) this.#rate = this.#recovered = 0;
      // Missing telemetry, idle gaps and unrelated writes break the sample.
      this.#delivered = this.#duration = this.#clean = this.#recovering = 0;
      return;
    }
    if (before === 0) {
      this.#duration = this.#delivered = 0;
      if (!this.#rate) return;
      // Increase cautiously on sustained successful writes. Eventually
      // remove the ceiling to allow a new workload to find its own rate.
      this.#recovering += ms;
      if (++this.#clean >= 3 && this.#recovering >= 500) {
        if (++this.#recovered >= 4) this.#rate = this.#recovered = 0;
        this.#clean = this.#recovering = 0;
      }
      return;
    }
    this.#clean = this.#recovering = this.#recovered = 0;
    this.#duration += ms;
    this.#delivered += previous - before;
    if (this.#duration >= 120) this.#update();
  }

  #update() {
    this.#clean = this.#recovering = this.#recovered = 0;
    // Leave headroom to clear the queue. React immediately to falling
    // capacity, smooth increases and keep a stalled stream able to retry.
    const sample = Math.max(1, Math.floor(900 * this.#delivered / this.#duration));
    this.#rate = !this.#rate || sample < this.#rate ? sample : Math.round((3*this.#rate + sample)/4);
    this.#duration = this.#delivered = 0;
  }
}

function valid(bytes) {
  return Number.isSafeInteger(bytes) && bytes >= 0;
}
