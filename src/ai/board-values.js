// Daybreak treats concrete values in generated text as quotations. Compare
// complete tokens (e.g. $5 must not match $50), only against cited entries.
// This checks spelling, not whether a statement follows from a source.
const clock = /\b(?:noon|midnight|\d{1,2}:\d{2}(?::\d{2})?(?:\s*[ap]\.?m)?|\d{1,2}\s*[ap]\.?m)\b/gi;
const date = /\b\d{1,4}[-/]\d{1,2}[-/]\d{1,4}\b/g;
const amount = /(?:[-+]?\p{Sc}|\b(?:USD|EUR|GBP|CAD))\s*[-+]?\d+(?:[.,]\d+)*|(?<![\p{L}\p{N}])[-+]?\d+(?:[.,]\d+)*\s*(?:%|(?:USD|EUR|GBP|CAD|points?|pts)\b)/giu;

function values(text) {
  const normalized=text.normalize('NFKC');
  return [clock,date,amount].flatMap(re=>Array.from(normalized.matchAll(re),
    ([value])=>value.toLowerCase().replace(/\s+/g,'')));
}

export function supportedValues(answer,refs,evidence) {
  const claims=values(answer);
  if (!claims.length) return true;
  const quoted=new Set(evidence.filter(entry=>refs.includes(entry.ref)).flatMap(entry=>values(entry.text)));
  return claims.every(value=>quoted.has(value));
}
