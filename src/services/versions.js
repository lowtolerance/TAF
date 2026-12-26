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
