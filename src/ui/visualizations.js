import {createElement as h} from './node.js';
import {literal} from './literal.js';
import {subcells} from './brushes.js';
import {chartTypes,drawChart,maxSeries,short,sparkline} from './chart-renderer.js';
import {Screen} from '../term/screen.js';

const palette=[11,14,10,13,12,9,15,6];
function label(value) {
  if (typeof value!=='string' || value.length>256) throw TypeError('Expected a short plot label');
  return literal(value);
}
function numbers(values,limit,gaps=false) {
  if (!(Array.isArray(values) || values instanceof Float32Array || values instanceof Float64Array) ||
      values.length>limit) throw RangeError('Invalid plot data length');
  for (const v of values) {
    if (gaps && v==null) continue;
    if (!Number.isFinite(v) || Math.abs(v)>1e100 || (gaps && v!==0 && Math.abs(v)<1e-100))
      throw RangeError('Plot value out of range');
  }
  return values;
}
function summary(values) {
  let min=Infinity,max=-Infinity,last;
  for (const n of values) if (n!=null) {
    min=Math.min(min,n); max=Math.max(max,n); last=n;
  }
  return last===undefined ? 'No data' : 'min '+short(min)+', max '+short(max)+', last '+short(last);
}
function plot(box,description,paint) {
  return h('container',box,({cols,rows},encoding)=>{
    if (!cols || !rows) return null;
    const frame=paint(cols,rows,encoding);
    return h('surface',{frame,pointerEvents:'none',describe:()=>description});
  });
}
export function Chart({type='line',title='',labels,data,series,accessibleLabel,bg=-1,...box}) {
  if (!chartTypes.includes(type) || (data!==undefined)===(series!==undefined))
    throw TypeError('Expected a chart type and either data or series');
  const groups=series ?? [{values:data}];
  if (!Array.isArray(groups) || !groups.length || groups.length>maxSeries) throw RangeError('Expected 1 to 8 series');
  const specs=Array.from(groups,({name='',values})=>({
    name:label(name),values:Array.from(numbers(values,4096,true),v=>v ?? undefined),
  }));
  const n=specs[0].values.length;
  if (specs.some(s=>s.values.length!==n) || (labels!==undefined && (!Array.isArray(labels) || labels.length!==n)))
    throw RangeError('Chart lengths differ');
  const spec={type,title:label(title),series:specs,labels:labels ? Array.from(labels,label) : Array.from({length:n},(_,i)=>String(i+1))};
  const colors={paper:bg,head:15,soft:7,dim:7,rule:8,axis:7,series:groups.map((s,i)=>s.color ?? palette[i])};
  const description=[label(accessibleLabel ?? (title || type+' chart')),...specs.map((s,i)=>
    (s.name || 'Series '+(i+1))+' '+summary(s.values))].join('. ');
  return plot(box,description,(cols,rows,encoding)=>drawChart(spec,cols,rows,colors,encoding));
}

export function Sparkline({values,accessibleLabel='Trend',fg=11,bg=-1,h:height=1,...box}) {
  numbers(values,65536);
  return plot({...box,h:height},label(accessibleLabel)+' '+summary(values),(cols,rows,encoding)=>{
    const screen=new Screen(cols,rows);
    const count=Math.min(cols,values.length);
    const points=Array.from({length:count},(_,i)=>{
      const from=Math.floor(i*values.length/count),end=Math.floor((i+1)*values.length/count);
      let total=0;
      for (let j=from;j<end;j++) total+=values[j]/(end-from);
      return total;
    });
    screen.put(0,0,sparkline(points,encoding),{fg,bg});
    return screen;
  });
}

export function Meter({value,min=0,max=1,warning,warningFg=12,fg=10,accessibleLabel='Level',h:height=1,...box}) {
  if (![min,max,value,warning ?? 0,max-min].every(Number.isFinite) || max<=min)
    throw RangeError('Invalid meter range');
  const fraction=(Math.min(max,Math.max(min,value))-min)/(max-min);
  return h('progress',{...box,h:height,fg:warning!==undefined && value>=warning ? warningFg : fg,
    value:fraction,accessibleLabel:label(accessibleLabel)+' '+value+' ('+min+' to '+max+')'});
}

export function Waveform({samples,accessibleLabel='Waveform',fg=11,bg=-1,...box}) {
  numbers(samples,262144);
  return plot(box,label(accessibleLabel)+' '+summary(samples),(cols,rows)=>{
    const canvas=subcells(cols,rows,bg);
    const y=v=>Math.round((1-Math.min(1,Math.max(-1,v)))*(canvas.height-1)/2);
    // Preserve narrow impulses by plotting each column's full sample envelope.
    for (let x=0;x<cols && samples.length;x++) {
      const from=Math.floor(x*samples.length/cols),end=Math.floor((x+1)*samples.length/cols);
      let low=samples[from],high=low;
      for (let i=from+1;i<end;i++) {
        low=Math.min(low,samples[i]); high=Math.max(high,samples[i]);
      }
      canvas.line(x,y(low),x,y(high),fg);
    }
    return canvas.frame;
  });
}
