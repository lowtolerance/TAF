const special = new Map([[9,'tab'],[13,'enter'],[27,'escape'],[127,'backspace'],
  [57348,'insert'],[57349,'delete'],[57350,'left'],[57351,'right'],[57352,'up'],
  [57353,'down'],[57354,'pageup'],[57355,'pagedown'],[57356,'home'],[57357,'end']]);
for (const [i,name] of ["leftshift","leftctrl","leftalt","leftsuper","lefthyper","leftmeta",
  "rightshift","rightctrl","rightalt","rightsuper","righthyper","rightmeta","isolevel3shift","isolevel5shift"].entries())
  special.set(57441+i,name);
special.set(57358,"capslock");
special.set(57360,"numlock");
const finals = {A:'up',B:'down',C:'right',D:'left',H:'home',F:'end',P:'f1',Q:'f2',S:'f4'};
const tilde = {2:'insert',3:'delete',5:'pageup',6:'pagedown',13:'f3',15:'f5',
  17:'f6',18:'f7',19:'f8',20:'f9',21:'f10',23:'f11',24:'f12'};

export function kittyKey(seq) {
  if (seq === '\x1b[O') return {key:{name:'cancel'},phase:'cancel'};
  if (seq === '\x1b[I') return;
  if (seq.length>512) return;
  const m = /^\x1b\[(\d{1,7})(?::(\d{0,7})(?::(\d{1,7}))?)?(?:;(\d{0,3})(?::([123]))?(?:;([\d:]+))?)?([u~ABCDHFPQS])$/.exec(seq);
  if (!m) return;
  const [,primary,shifted,base,mask,type,text,final]=m;
  const code=Number(primary), mods=Number(mask || 1)-1;
  if (mods<0 || mods>255 || (shifted!==undefined && (final!=='u' || (!shifted && !base)))) return;
  const name = final==='u' ? special.get(code) : final==='~' ? tilde[code] : code===1 && finals[final];
  let key;
  if (name) key={name};
  else if (final==='u' && printable(code) && !(code>=0xe000 && code<=0xf8ff)) {
    const ch=String.fromCodePoint(code);
    key=mods&4 && /^[a-z]$/.test(ch) ? {name:ch} : {name:'char',ch};
  } else if (final==='u' && code===0 && text && type!=='3') key={name:'text'};
  else return;
  if (shifted) {
    if (!printable(+shifted)) return;
    key.shiftedKey=String.fromCodePoint(+shifted);
  }
  if (base) {
    if (!printable(+base)) return;
    key.baseKey=String.fromCodePoint(+base);
  }
  if (text) {
    const points=text.split(':');
    if (points.some(p=>!/^\d{1,7}$/.test(p) || !printable(+p))) return;
    if (type!=='3') key.text=String.fromCodePoint(...points.map(Number));
  }
  for (const [bit,field] of modifiers.entries()) if (mods & (1<<bit)) key[field]=true;
  if (key.shift && key.name==='tab') key.name='backtab';
  return {key,phase:type==='3'?'release':type==='2'?'repeat':'press'};
}

const modifiers=['shift','alt','ctrl','super','hyper','meta','capsLock','numLock'];
function printable(n) {
  return n>=32 && n<=0x10ffff && !(n>=127 && n<160) && !(n>=0xd800 && n<=0xdfff);
}
