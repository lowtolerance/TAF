import {namespaced} from './locale-key.js';
// Catalog keys are namespaced by the host. Encoding is a later display choice.
const clean = value => value.replace(/[\p{Cc}\p{Cs}\p{Zl}\p{Zp}\p{Bidi_Control}]/gu,'?');
export function createLocale({locale='en',fallback='en',timeZone='UTC',catalogs={}}={}) {
  const [preferred] = Intl.getCanonicalLocales(locale);
  const [base] = Intl.getCanonicalLocales(fallback);
  const numbers = new Intl.NumberFormat(preferred);
  const dates = new Intl.DateTimeFormat(preferred,{timeZone,dateStyle:'medium',timeStyle:'short'});
  const chain = [...new Set([preferred,new Intl.Locale(preferred).language,base])].map(tag=>({
    catalog:Object.hasOwn(catalogs,tag) ? catalogs[tag] : {},
    rules:new Intl.PluralRules(tag),
  }));
  function text(key,values={}) {
    if (typeof key!=='string' || !namespaced.test(key))
      throw TypeError('Expected a namespaced catalog key');
    for (const {catalog,rules} of chain) {
      if (!Object.hasOwn(catalog,key)) continue;
      let template = catalog[key];
      if (template && typeof template==='object') {
        if (!Number.isFinite(values.count)) throw TypeError('Expected a numeric count');
        template = template[rules.select(values.count)] ?? template.other;
      }
      if (typeof template!=='string') continue;
      // Only templates control line layout. Values cannot inject extra rows.
      return template.split(/\r?\n/).map(line=>clean(line.replace(/\{([A-Za-z][A-Za-z0-9_]*)\}/g,(_,name)=>{
        const value = Object.hasOwn(values,name) ? values[name] : undefined;
        if (Number.isFinite(value)) return numbers.format(value);
        if (typeof value==='string') return value;
        throw TypeError('Missing catalog value '+name);
      }))).join('\n');
    }
    return key;
  }
  return Object.freeze({locale:preferred,text,number:n=>clean(numbers.format(n)),date:d=>clean(dates.format(d))});
}
