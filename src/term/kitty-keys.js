// Kitty progressive enhancement flags 1 + 2 + 8. No alternate layouts
// or associated text requested. Ignore unsupported private functional keys.
const special = new Map([[9,'tab'],[13,'enter'],[27,'escape'],[127,'backspace'],
  [57348,'insert'],[57349,'delete'],[57350,'left'],[57351,'right'],[57352,'up'],
  [57353,'down'],[57354,'pageup'],[57355,'pagedown'],[57356,'home'],[57357,'end']]);
const finals = {A:'up',B:'down',C:'right',D:'left',H:'home',F:'end',P:'f1',Q:'f2',S:'f4'};
const tilde = {2:'insert',3:'delete',5:'pageup',6:'pagedown',13:'f3',15:'f5',
  17:'f6',18:'f7',19:'f8',20:'f9',21:'f10',23:'f11',24:'f12'};

export function kittyKey(seq) {
  if (seq === '\x1b[O') return {key:{name:'cancel'},phase:'cancel'};
  if (seq === '\x1b[I') return;
  const m = /^\x1b\[(\d{1,7})(?:;([1-9]\d{0,2})(?::([123]))?)?([u~ABCDHFPQS])$/.exec(seq);
  if (!m) return;
  const code = Number(m[1]), mods = Number(m[2] ?? 1)-1;
  if (mods>255 || mods&56) return;
  const final = m[4];
  const name = final==='u' ? special.get(code) : final==='~' ? tilde[code] : code===1 && finals[final];
  let key;
  if (name) key = {name};
  else if (final==='u' && code>=32 && code<=0x10ffff && !(code>=127 && code<160) &&
      !(code>=0xd800 && code<=0xf8ff)) {
    const ch = String.fromCodePoint(code);
    key = mods&4 && /^[a-z]$/.test(ch) ? {name:ch} : {name:'char',ch};
  } else return;
  if (mods&1) {
    if (key.name==='tab') key.name='backtab';
    else key.shift=true;
  }
  if (mods&2) key.alt=true;
  if (mods&4) key.ctrl=true;
  return {key,phase:m[3]==='3'?'release':m[3]==='2'?'repeat':'press'};
}
