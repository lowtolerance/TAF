import {parseUniqueJSON} from '../services/json.js';

// Both generated replies and navigation must use this review's exact labels.
export function validRefs(available,refs) {
  return Array.isArray(refs) && refs.length>0 && refs.length<=available.length &&
    new Set(refs).size===refs.length && Array.from(refs).every(ref=>available.includes(ref));
}

// Replies are inert text. Only the host can resolve a reference to a route.
const unsafe=/[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/u;
const link=/\b(?:https?|ftp|file|mailto|tel|telnet|javascript|data|taf):\S|\bwww\.|\/\/[\p{L}\p{N}\[]|\[[^\]]+\]\(\S/iu;
// Cyrillic Dze resembles S even after normalization.
const label=/^(?:[LRS\u0405]\p{Nd}+|IMG\p{Nd}*)$/iu;

export function citedAnswer(text,available,limit) {
  const value=parseUniqueJSON(text,'Duplicate key');
  if (!value || Object.keys(value).length!==2 || !Object.hasOwn(value,'answer') ||
      !Object.hasOwn(value,'refs') || !validRefs(available,value.refs) ||
      typeof value.answer!=='string' || !value.answer.trim() || value.answer.length>limit ||
      unsafe.test(value.answer) || link.test(value.answer.normalize('NFKC')))
    throw Error('INVALID_ANSWER');

  // Inline labels are optional. Recognize case, width and accent variants
  // to reject lookalikes, but accept only an exact original token. Match
  // whole words to avoid treating a code identifier like stepS1 as a label.
  for (const [token] of value.answer.matchAll(/[\p{L}\p{M}\p{N}_$]+/gu)) {
    const folded=token.normalize('NFKD').replace(/\p{M}/gu,'');
    if (label.test(folded) && !value.refs.includes(token)) throw Error('INVALID_ANSWER');
  }
  // A standalone bracketed source marker also needs a known prefix.
  // Leave ordinary prose (e.g. Q4) and subscripts (e.g. rows[i2]) alone.
  for (const [,ref] of value.answer.matchAll(/(?<![\p{L}\p{N}_$])\[\s*(\p{L}\s*\p{Nd}+)\s*\]/gu)) {
    if (!value.refs.includes(ref)) throw Error('INVALID_ANSWER');
  }
  return value;
}
