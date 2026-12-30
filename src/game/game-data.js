const text=new TextEncoder();
function check(ok) {
  if (!ok) throw TypeError('Invalid game replication data');
}

function field(obj,key) {
  const desc=Object.getOwnPropertyDescriptor(obj,key);
  check(desc?.enumerable && Object.hasOwn(desc,'value'));
  return desc.value;
}

// Freeze a detached tree at each ownership boundary. Never execute toJSON,
// getters or an iterator supplied by a sender. Charge repeated references too.
export function copy(value,limit=1048576,levels=32) {
  let remaining=limit;
  function read(item,depth) {
    check(--remaining>=0 && depth<=levels);
    if (item===null || typeof item==='boolean') return item;
    if (typeof item==='number') { check(Number.isFinite(item)); return item || 0; }
    if (typeof item==='string') { check((remaining-=item.length)>=0); return item; }
    check(typeof item==='object');
    if (Array.isArray(item)) {
      check(Object.getPrototypeOf(item)===Array.prototype && item.length<=remaining && Reflect.ownKeys(item).length===item.length+1);
      const result=[];
      for (let i=0;i<item.length;i++) result.push(read(field(item,String(i)),depth+1));
      return Object.freeze(result);
    }
    const proto=Object.getPrototypeOf(item);
    check(proto===Object.prototype || proto===null);
    const result={};
    for (const key of Reflect.ownKeys(item)) {
      check(typeof key==='string' && key!=='__proto__' && key!=='prototype' && key!=='constructor' &&
        key!=='toJSON' && (remaining-=key.length)>=0);
      result[key]=read(field(item,key),depth+1);
    }
    return Object.freeze(result);
  }
  const result=read(value,0);
  check(text.encode(JSON.stringify(result)).byteLength<=limit);
  return result;
}
