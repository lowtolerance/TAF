import {parseUniqueJSON} from './json.js';

export const maxLocalePackBytes = 256 * 1024;
const pluralForms = ['zero','one','two','few','many','other'];
const namespaced = /^[a-z][a-z0-9_-]*(\.[a-z][a-z0-9_-]*)+$/i;
const placeholder = /\{([A-Za-z][A-Za-z0-9_]*)\}/g;
const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const unsafe = /[\p{Cc}\p{Cs}\p{Zl}\p{Zp}\p{Bidi_Control}]/u;

function decode(source) {
  const bytes = typeof source === 'string' ? Buffer.byteLength(source)
    : source instanceof Uint8Array ? source.byteLength : 0;
  if (!bytes || bytes > maxLocalePackBytes) throw TypeError('Expected a nonempty locale pack of up to 256 KiB');
  if (typeof source === 'string') return source.replace(/^\uFEFF/,'');
  try { return new TextDecoder('utf-8',{fatal:true}).decode(source); }
  catch { throw TypeError('Expected a UTF-8 locale pack'); }
}

function categories(locale) {
  if (locale === undefined) return pluralForms;
  if (typeof locale === 'string' && locale.length <= 96) {
    try {
      if (Intl.PluralRules.supportedLocalesOf(locale).length)
        return new Intl.PluralRules(locale).resolvedOptions().pluralCategories;
    } catch { /* Omit raw locale input from diagnostics. */ }
  }
  throw TypeError('Expected a locale supported by Intl.PluralRules');
}

// Match createLocale's named values. Repeating or reordering an existing
// placeholder is safe. Introducing a value would change the caller contract.
function parameters(text,key) {
  if (typeof text !== 'string' || text.length > 4096 || !text.trim() || unsafe.test(text))
    throw TypeError('Expected safe single-line text of up to 4096 characters for '+key);
  const names = new Set();
  const literal = text.replace(placeholder,(_,name)=>{ names.add(name); return ''; });
  if (/[{}]/.test(literal)) throw TypeError('Malformed placeholder in '+key);
  return [...names].sort().join(',');
}

function signatures(pack,forms) {
  if (!record(pack)) throw TypeError('Expected a flat locale pack object');
  const keys = Object.keys(pack);
  if (!keys.length || keys.length > 2048) throw TypeError('Expected 1 to 2048 catalog keys');
  const result = new Map();
  for (const key of keys) {
    if (key.length > 128 || !namespaced.test(key)) throw TypeError('Expected dotted catalog keys of up to 128 characters');
    const message = pack[key];
    if (typeof message === 'string') {
      result.set(key,parameters(message,key));
      continue;
    }
    if (!record(message) || !Object.hasOwn(message,'other')) throw TypeError('Expected text or a plural with other for '+key);
    const names = parameters(message.other,key);
    for (const [form,text] of Object.entries(message)) {
      if (!forms.includes(form)) throw TypeError('Invalid plural category for '+key);
      if (parameters(text,key) !== names) throw TypeError('Inconsistent plural placeholders for '+key);
    }
    result.set(key,names);
  }
  return result;
}

export function parseLocalePack(source,{locale,base}={}) {
  const json = decode(source);
  let pack;
  try { pack = parseUniqueJSON(json,'Duplicate translation key or plural category'); }
  catch (error) {
    if (error instanceof SyntaxError) throw TypeError('Malformed locale pack JSON');
    throw error;
  }
  const actual = signatures(pack,categories(locale));
  if (base !== undefined) {
    const expected = signatures(base,pluralForms);
    for (const [key,names] of expected) {
      if (!actual.has(key)) throw TypeError('Missing translation for '+key);
      if (typeof pack[key] !== typeof base[key]) throw TypeError('Changed plural structure for '+key);
      if (actual.get(key) !== names) throw TypeError('Changed placeholders for '+key);
    }
    for (const key of actual.keys()) if (!expected.has(key)) throw TypeError('Extra translation for '+key);
  }
  for (const message of Object.values(pack)) if (record(message)) Object.freeze(message);
  return Object.freeze(pack);
}

// Brackets reveal clipped edges and printable padding works on CP437 too.
// Do not split graphemes, change tokens or substitute an actual language.
function expand(text) {
  const padding = Math.max(1,Math.ceil([...text.replace(placeholder,'')].length/3));
  return '['+text+'~'.repeat(padding)+']';
}

export function pseudoLocalePack(source) {
  const base = parseLocalePack(source);
  const result = {};
  for (const [key,message] of Object.entries(base)) {
    result[key] = typeof message === 'string' ? expand(message)
      : Object.fromEntries(Object.entries(message).map(([form,text])=>[form,expand(text)]));
  }
  // The CLI emits this JSON with one trailing newline. Expansion must leave
  // an artifact that the same loader can consume within the same limits.
  return parseLocalePack(JSON.stringify(result)+'\n');
}
