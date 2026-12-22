import { literal } from '../ui/literal.js';
import { strWidth } from '../term/width.js';

export function clean(value) {
  return literal(String(value).replace(/\r?\n/g,' ↵ ').replace(/\t/g,'  '));
}
export function display(cell) {
  if (cell.kind==='blob') return 'BLOB · '+cell.size+' B';
  if (cell.text==='') return "''";
  return clean(cell.text)+(cell.cut ? '…' : '');
}

export function widths({columns,rows}) {
  return columns.map(({name},i) => Math.min(30,Math.max(6,strWidth(name)+4,
    ...rows.map(row => strWidth(display(row[i]))+2))));
}

// CSV is for spreadsheets. Protect text that a spreadsheet might evaluate,
// keep numeric values numeric, and distinguish an empty string from NULL.
export function csv({columns,rows}) {
  function quote(text) {
    if (/^\s*[=+@-]/.test(text)) text="'"+text;
    return '"'+text.replaceAll('"','""')+'"';
  }
  function field(c) {
    if (c.cut) throw new Error('Preview contains clipped values. Use a smaller projection to export.');
    if (c.kind==='null') return '';
    if (c.kind==='blob') return quote("X'"+c.text+"'");
    if (c.kind==='text') return quote(c.text);
    return c.text;
  }
  return [columns.map(c=>quote(c.name)).join(','),...rows.map(r=>r.map(field).join(','))].join('\r\n')+'\r\n';
}
