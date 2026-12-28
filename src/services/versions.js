// Package stores have a fixed compatibility target. A numeric API target
// is separate from the installed npm package's prerelease version.
export const supportedTarget = value => value==='1.3.0' || value==='1.4.0' || value==='1.5.0';

export const version = /^(0|[1-9]\d{0,6})(\.(0|[1-9]\d{0,6})){2}$/;

// Schema 1 accepts three bounded numeric components without pre-release tags.
export function compareVersions(a,b) {
  const left = a.split('.').map(Number);
  const right = b.split('.').map(Number);
  return left[0]-right[0] || left[1]-right[1] || left[2]-right[2];
}

export function compatible(range, host) {
  if (typeof host!=='string' || !version.test(host) || typeof range !== 'string') return false;
  if (!range.startsWith('^')) return range === host;
  const min = range.slice(1);
  if (!version.test(min)) return false;
  return min.startsWith('1.') && host.startsWith('1.') && compareVersions(host,min)>=0;
}
