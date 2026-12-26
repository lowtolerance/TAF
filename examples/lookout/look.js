// Shared colors and words for every screen.
import { createElement as h, createTheme } from '@lowtolerance/taf';
import { hex } from '@lowtolerance/taf/term/screen';

export const c = {bg:hex('0f1720'), panel:hex('18232f'), line:hex('2b3b4b'), pick:hex('24425c'), text:hex('e8eef2'), soft:hex('a4b4c0'),
  dim:hex('6d8191'), up:hex('4cc38a'), warn:hex('f2b84b'), down:hex('ff6b5e'), black:hex('0a0f14'), deep:hex('5a1f22')};
export const theme = createTheme({
  base:{fg:c.text,bg:c.bg}, box:{fg:c.dim,bg:c.bg}, title:{fg:c.text,at:1}, field:{fg:c.text,bg:c.panel}, button:{fg:c.text,bg:c.line},
  status:{fg:c.soft,bg:c.panel}, focus:{fg:c.black,bg:c.warn}, selected:{fg:c.text,bg:c.pick}, header:{fg:c.dim}, error:{fg:c.down},
  disabled:{fg:c.dim}, placeholder:{fg:c.dim}, progress:{fg:c.up,bg:c.panel},
});
export const tint = {up:c.up, warn:c.warn, down:c.down, new:c.dim};
export const label = {up:'Up', warn:'Warn', down:'Down', new:'...'};

export function span(ms) {
  const s = Math.max(0,Math.round(ms/1000));
  if (s < 60) return s + 's';
  if (s < 3600) return Math.floor(s/60) + 'm';
  if (s < 86400) return Math.floor(s/3600) + 'h ' + Math.floor(s%3600/60) + 'm';
  return Math.floor(s/86400) + 'd ' + Math.floor(s%86400/3600) + 'h';
}
export const clock = at => new Date(at).toTimeString().slice(0,5);
export const percent = share => share === null || share === undefined ? '-' : share === 1 ? '100%' : (Math.floor(share*1000)/10).toFixed(1) + '%';
export const measure = s => s.status === 'new' ? '' : s.check.kind === 'disk' || s.check.kind === 'cert' ? '' : s.ms + ' ms';

export function wrap(text, width) {
  const lines = [''];
  for (const word of String(text).split(/\s+/)) {
    if (lines.at(-1) && lines.at(-1).length+1+word.length > width) lines.push('');
    lines[lines.length-1] += (lines.at(-1) ? ' ' : '') + word;
  }
  return lines.join('\n');
}

/** A row painted edge to edge. Status cells fill their width, text does not. */
export const band = (bg, ...cells) => h('row',{h:1}, cells.filter(Boolean).flatMap((cell, i) => i ? [h('status',{w:1,bg}),cell] : [cell]));

/** Most recent results on the right. Trouble is taller as well as redder. */
export const graph = (s, w, bg = c.bg) => h('row',{w,h:1}, Array.from({length:w},(_, i) => {
  const r = s.history[s.history.length-w+i];
  return h('text',{w:1,bg,fg:r ? tint[r.status] : c.line}, !r ? '·' : r.status === 'up' ? '▄' : '█');
}));
export const bar = (keys, right = '') => h('status',{bg:c.panel,fg:c.soft,overflow:'clip'},' ' + keys + (right ? '   ' + right : ''));
