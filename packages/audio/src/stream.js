// A buffer between something that makes sound in pieces and a mixer that takes
// it evenly. The two clocks never quite agree, so it plays a hair fast or slow
// to stay a steady distance behind.
const TARGET = .045;

export class StreamVoice {
  constructor(rate) { this.rate = rate; this.own = 0; this.running = false; this.at = 0; this.count = 0; this.head = 0; }
  push(samples, own) {
    if (own !== this.own) { this.own = own; this.size = Math.ceil(own/2); this.l = new Float32Array(this.size); this.r = new Float32Array(this.size); this.at = this.count = this.head = 0; this.running = false; }
    const n = samples.length>>1;
    for (let i = n > this.size ? n-this.size : 0; i < n; i++) {
      this.l[this.head] = samples[i*2]/32768; this.r[this.head] = samples[i*2+1]/32768;
      if (++this.head === this.size) this.head = 0;
    }
    this.count = Math.min(this.size,this.count+n);
    // Far too much waiting means the listener stalled. Drop to the present.
    if (this.count > own*.2) { this.count = Math.ceil(own*TARGET); this.at = 0; }
  }
  render(left, right, n) {
    if (!this.own) return true;
    if (!this.running) { if (this.count < this.own*TARGET) return true; this.running = true; this.at = 0; this.ease = 0; }
    const {l, r, size, own} = this, ahead = this.count/own-TARGET, step = own/this.rate*(1+Math.max(-.01,Math.min(.01,ahead*.2)));
    let from = this.head-this.count; if (from < 0) from += size;
    for (let i = 0; i < n; i++) {
      const k = Math.floor(this.at);
      if (k+1 >= this.count) { this.running = false; this.count = 0; break; }
      const t = this.at-k; let a = from+k; if (a >= size) a -= size;
      const b = a+1 === size ? 0 : a+1;
      if (this.ease < 1) this.ease = Math.min(1,this.ease+1/256);   // no click when it starts
      left[i] = (l[a]+(l[b]-l[a])*t)*this.ease; right[i] = (r[a]+(r[b]-r[a])*t)*this.ease;
      this.at += step;
    }
    const used = Math.min(this.count,Math.floor(this.at));
    this.count -= used; this.at -= used;
    return true;
  }
}
