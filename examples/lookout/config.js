// lookout.json is an operator's file, but it is still input. Every accepted
// field is rebuilt here, so a bad edit cannot reach the scheduler.
const printable = (v, max, what) => {
  if (typeof v !== 'string' || !v.trim() || v.length > max || /[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/u.test(v)) throw Error(what);
  return v.trim();
};

export function prepareConfig(raw) {
  if (!raw || !Array.isArray(raw.checks) || !raw.checks.length || raw.checks.length > 64)
    throw Error('"checks" must list 1 to 64 checks');
  const names = new Set();
  const checks = raw.checks.map((c, i) => {
    const name = printable(c?.name, 32, 'Check ' + (i+1) + ' needs a name of up to 32 characters');
    if (names.has(name)) throw Error('Two checks are named "' + name + '"');
    names.add(name);
    const number = (key, lo, hi, fallback) => {
      const v = c[key] ?? fallback;
      if (!Number.isFinite(v) || v < lo || v > hi) throw Error('"' + name + '": ' + key + ' must be ' + lo + ' to ' + hi);
      return v;
    };
    const kinds = ['web','port','cert','disk'].filter(k => c[k] !== undefined);
    if (kinds.length !== 1) throw Error('"' + name + '" needs exactly one of web, port, cert or disk');
    const [kind] = kinds;
    const target = printable(c[kind], 512, '"' + name + '": ' + kind + ' must be text');
    const check = {id:name, name, kind, target, group:c.group === undefined ? '' : printable(c.group, 24, '"' + name + '": group is too long'),
      every:number('every',2,86400,kind === 'cert' ? 3600 : kind === 'disk' ? 60 : 30), timeout:number('timeout',1,5,4)};
    if (kind === 'web') {
      let url;
      try { url = new URL(target); } catch { throw Error('"' + name + '" needs a full web address'); }
      if (!['http:','https:'].includes(url.protocol) || url.username || url.password)
        throw Error('"' + name + '" must be a plain http or https address without a password');
      check.slow = number('slow',1,60000,1500);
      check.contains = c.contains === undefined ? '' : printable(c.contains, 200, '"' + name + '": contains is too long');
    } else if (kind === 'disk') check.free = number('free',0,99,10);
    else {
      const at = /^(\[[0-9a-fA-F:.]+\]|[^:\s/]+)(?::(\d{1,5}))?$/.exec(target);
      const port = Number(at?.[2] ?? (kind === 'cert' ? 443 : NaN));
      if (!at || !Number.isInteger(port) || port < 1 || port > 65535) throw Error('"' + name + '" needs host:port');
      Object.assign(check,{host:at[1].replace(/^\[|\]$/g,''),port});
      if (kind === 'cert') check.days = number('days',0,365,14);
      else check.slow = number('slow',1,60000,1000);
    }
    return Object.freeze(check);
  });
  const failures = raw.failures ?? 2;
  if (!Number.isInteger(failures) || failures < 1 || failures > 10) throw Error('"failures" must be 1 to 10');
  return Object.freeze({checks:Object.freeze(checks), failures});
}

export const starter = {
  failures:2,
  checks:[
    {name:'Example site', web:'https://example.com', contains:'Example Domain', every:60, group:'Web'},
    {name:'Example certificate', cert:'example.com', days:14, group:'Web'},
    {name:'This disk', disk:'.', free:10, group:'This computer'},
  ],
};
