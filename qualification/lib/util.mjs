import {createHash} from 'node:crypto';
import {readFileSync,readdirSync,mkdirSync,writeFileSync} from 'node:fs';
import {dirname,join} from 'node:path';

export const sha256 = data => createHash('sha256').update(data).digest('hex');
export const readJson = path => JSON.parse(readFileSync(path,'utf8'));
export function writeJson(path,value) {
  mkdirSync(dirname(path),{recursive:true});
  writeFileSync(path,JSON.stringify(value,null,2)+'\n');
}

/** Every regular file below dir, as sorted slash-separated relative paths. */
export function walk(dir,skip = () => false,at = '') {
  const out = [];
  for (const entry of readdirSync(join(dir,at),{withFileTypes:true})) {
    const path = at ? at+'/'+entry.name : entry.name;
    if (skip(path)) continue;
    if (entry.isDirectory()) out.push(...walk(dir,skip,path));
    else if (entry.isFile()) out.push(path);
  }
  return out.sort();
}

/** One digest for a set of files: same names and bytes, same digest, on any OS. */
export function digestFiles(dir,files = walk(dir,p => p === 'node_modules')) {
  return sha256(files.slice().sort().map(f => f+'\0'+sha256(readFileSync(join(dir,f)))+'\n').join(''));
}

export function percentile(sorted,p) {
  return sorted.length ? sorted[Math.max(0,Math.ceil(sorted.length*p/100)-1)] : null;
}
export function distribution(values) {
  if (!values.length) return null;
  const s = values.slice().sort((a,b) => a-b);
  const n = v => Math.round(v*1000)/1000;
  return {samples:s.length,p50:n(percentile(s,50)),p95:n(percentile(s,95)),p99:n(percentile(s,99)),max:n(s.at(-1))};
}
export const median = values => {
  const s = values.slice().sort((a,b) => a-b), m = s.length >> 1;
  return s.length ? (s.length%2 ? s[m] : (s[m-1]+s[m])/2) : null;
};
export const round = (v,digits = 1) => v == null ? null : Math.round(v*10**digits)/10**digits;

/** Least-squares slope of [seconds, value] points, per hour. Null when there is too little to fit. */
export function slopePerHour(points) {
  if (points.length < 5) return null;
  const n = points.length, mx = points.reduce((s,p) => s+p[0],0)/n, my = points.reduce((s,p) => s+p[1],0)/n;
  let top = 0, bottom = 0;
  for (const [x,y] of points) { top += (x-mx)*(y-my); bottom += (x-mx)**2; }
  return bottom ? top/bottom*3600 : null;
}

/** Compare dotted versions: negative, zero or positive. */
export function compareVersions(a,b) {
  const parse = v => v.replace(/^v/,'').split('-')[0].split('.').map(Number);
  const x = parse(a), y = parse(b);
  for (let i = 0; i < 3; i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0)-(y[i] ?? 0);
  return 0;
}
