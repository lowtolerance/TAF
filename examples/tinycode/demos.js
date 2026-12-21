import { defineDemo } from './engine.js';

// To add a sketch, copy one entry and put the entire program between the
// method braces. Use the supplied frame values only, so seeking works.
// p(x, y, glyph, fg, bg = 0) rounds to the nearest cell. Later plots win.
export const demos = Object.freeze([
  defineDemo({
    name: 'Phase Shift',
    credit: 'TAF',
    draw({w, p, S, C, a}) {for(let x=0;x<w;x++)for(let i=0;i<7;i++)p(x,8+5*S(x/10+a+i*.3)+2*C(x/6-2*a),'░▒▓█▓▒░'[i],[4,12,14,15,13,9,1][i])},
  }),
  defineDemo({
    name: 'Orbit Bloom',
    credit: 'TAF',
    draw({p, S, C, a}) {for(let i=0;i<512;i++)p(31.5+29*C(i/81.5+a)*S(i/27.16-a),8.5+7.5*S(i/81.5+a)*S(i/27.16-a),'░▒▓█'[i%4],9+(i>>5)%7)},
  }),
]);
