import {chartTypes} from '@lowtolerance/taf/ui/chart-renderer';
export {chartTypes,maxSeries,ticks,short,drawChart,sparkline} from '@lowtolerance/taf/ui/chart-renderer';

const split = line => {
  const out = [];
  let value = '', quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"' && line[i+1] === '"') { value += '"'; i++; }
      else if (ch === '"') quoted = false;
      else value += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') { out.push(value.trim()); value = ''; }
    else value += ch;
  }
  out.push(value.trim());
  return out;
};
const number = text => /^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(text) ? Number(text) : undefined;

/** Read the small chart notation used inside documents and slides. */
export function parseChart(source) {
  const spec = {type:'column',title:'',labels:[],series:[]}, rows = [];
  for (const line of source.split('\n')) {
    if (!line.trim()) continue;
    const m = !rows.length && /^(type|title)\s*:\s*(.*)$/i.exec(line.trim());
    if (m) spec[m[1].toLowerCase()] = m[2].trim();
    else rows.push(split(line));
  }
  if (!chartTypes.includes(spec.type) || !rows.length) return;
  const header = rows[0].slice(1).every(cell => number(cell) === undefined) ? rows.shift() : undefined;
  const width = Math.max(0,...rows.map(row => row.length));
  if (!rows.length || width < 2) return;
  spec.labels = rows.map(row => row[0]);
  for (let c = 1; c < width; c++)
    spec.series.push({name:header?.[c] || (width > 2 ? `Series ${c}` : ''),values:rows.map(row => number(row[c] ?? ''))});
  if (!spec.series.some(s => s.values.some(v => v !== undefined))) return;
  return spec;
}
const quote = text => /[",\n]|^\s|\s$/.test(text) ? '"'+text.replaceAll('"','""').replaceAll('\n',' ')+'"' : text;
export function chartSource({type,title,labels,series}) {
  return [`type: ${type}`,...(title ? [`title: ${title}`] : []),
    ...(series.some(s => s.name) ? [['',...series.map(s => quote(s.name))].join(',')] : []),
    ...labels.map((label,i) => [quote(label),...series.map(s => s.values[i] ?? '')].join(','))].join('\n');
}
