/** Selection + scroll state for a vertical list. */
export class ListState {
  constructor() { this.sel = 0; this.top = 0; }

  clamp(n, h) {
    if (n === 0) { this.sel = 0; this.top = 0; return; }
    this.sel = Math.max(0, Math.min(n - 1, this.sel));
    if (this.sel < this.top) this.top = this.sel;
    if (this.sel >= this.top + h) this.top = this.sel - h + 1;
    this.top = Math.max(0, Math.min(this.top, Math.max(0, n - h)));
  }

  /** Handle navigation keys. Returns true if the key was used. */
  key(k, n, h) {
    if (!n) return false;
    if (k.name === 'up') this.sel = (this.sel - 1 + n) % n;
    else if (k.name === 'down') this.sel = (this.sel + 1) % n;
    else if (k.name === 'pageup') this.sel = Math.max(0, this.sel - (h - 1));
    else if (k.name === 'pagedown') this.sel = Math.min(n - 1, this.sel + (h - 1));
    else if (k.name === 'home') this.sel = 0;
    else if (k.name === 'end') this.sel = n - 1;
    else return false;
    this.clamp(n, h);
    return true;
  }
}
