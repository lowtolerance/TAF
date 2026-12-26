import {Screen,DEFAULT} from '../term/screen.js';

// Reuse Screen's cell rules, text, box and painter interfaces. Coverage is
// separate from the character so a literal space can erase a lower layer.
class Offscreen extends Screen {
  resize(cols,rows) {
    if (![cols,rows].every(n=>Number.isSafeInteger(n) && n>0) || cols*rows>262144)
      throw RangeError('Expected an offscreen surface of at most 262144 cells');
    super.resize(cols,rows);
    this.coverage = new Uint8Array(cols*rows);
  }

  set(x,y,ch,fg,bg,at) {
    if (!Number.isInteger(x) || !Number.isInteger(y) || x<0 || y<0 || x>=this.cols || y>=this.rows) return;
    super.set(x,y,ch,fg,bg,at);
    const i = y*this.cols+x;
    this.coverage[i] = 255;
    if (x+1<this.cols && this.ch[i+1]==='') this.coverage[i+1] = 255;
  }

  erase() {
    this.ch.fill(' ');
    this.fg.fill(DEFAULT);
    this.bg.fill(DEFAULT);
    this.at.fill(0);
    this.coverage.fill(0);
  }

  snapshot() { return {...super.snapshot(),coverage:this.coverage.slice()}; }

  restore(frame) {
    if (frame.cols!==this.cols || frame.rows!==this.rows) return;
    if (frame.coverage!==undefined && frame.coverage?.length!==this.coverage.length)
      throw RangeError('Expected one coverage byte per source cell');
    super.restore(frame);
    if (frame.coverage===undefined) this.coverage.fill(255);
    else this.coverage.set(frame.coverage);
  }
}

export function createSurface(cols,rows) {
  return new Offscreen(cols,rows);
}
