// JSON.parse keeps only the last occurrence of a name. Compare decoded
// names so that a Unicode escape cannot conceal a duplicate key.
// Scan only syntactically valid, size-bounded JSON and skip quoted values.
export function parseUniqueJSON(json,duplicate) {
  const result = JSON.parse(json);
  const objects = [];
  for (const [token] of json.matchAll(/"(?:[^"\\]|\\.)*"\s*:?|[{}]/g)) {
    if (token==='{') objects.push(new Set());
    else if (token==='}') objects.pop();
    else if (token.endsWith(':')) {
      const key = JSON.parse(token.slice(0,-1));
      const fields = objects.at(-1);
      if (fields.has(key)) throw TypeError(duplicate);
      fields.add(key);
    }
  }
  return result;
}

export function encodeJSON(data,limit,checkObject) {
  // Do not let JSON.stringify silently coerce unsupported types or invoke getters.
  let remaining = limit;
  function check(value,depth) {
    if (depth>32 || --remaining<0) throw RangeError('Settings limit exceeded');
    if (value===null || typeof value==='boolean' || Number.isFinite(value)) return;
    if (typeof value==='string') {
      remaining -= value.length;
      if (remaining<0) throw RangeError('Settings limit exceeded');
      return;
    }
    checkObject?.(value);
    const array = Array.isArray(value);
    if (typeof value!=='object' || Object.hasOwn(value,'toJSON') ||
        !(array || [Object.prototype,null].includes(Object.getPrototypeOf(value))))
      throw TypeError('Expected JSON data');
    const keys = Reflect.ownKeys(value);
    if (array && (keys.length!==value.length+1 ||
        keys.some((key,i)=>key!==(i===value.length?'length':String(i)))))
      throw TypeError('Expected a dense array');
    for (const key of keys) {
      if (array && key==='length') continue;
      const field = Object.getOwnPropertyDescriptor(value,key);
      if (typeof key!=='string' || !field.enumerable || !('value' in field)) throw TypeError('Expected JSON data');
      remaining -= key.length;
      check(field.value,depth+1);
    }
  }
  check(data,0);
  const json = JSON.stringify(data);
  if (Buffer.byteLength(json)>limit) throw RangeError('Settings limit exceeded');
  return json;
}
