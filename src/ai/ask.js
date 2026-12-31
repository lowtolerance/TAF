import {createReviewed} from './reviewed.js';

const prompt='Answer the question using only the supplied board entries. '+
  'If they do not establish the answer, say what is missing.';
const stop=new Set(('a an and are at be by can could did do does for from give has have how i in is it '+
  'me my of on or please show tell that the this to was what when where which who why will would you').split(' '));
const words=text=>new Set(text.normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}][\p{L}\p{N}\p{M}]*/gu));

// Use only the best coverage of distinct question words. Prefer title
// matches on a tie, then preserve the authorized briefing's order.
function select(records,question) {
  const terms=[...words(question)].filter(term=>!stop.has(term));
  if (!terms.length) return [];
  const best=[];
  let highest=0;
  for (const {id,kind,title,summary} of records) {
    const heading=words(title),body=words(kind+' '+summary);
    let hits=0,titles=0;
    for (const term of terms) {
      if (heading.has(term)) {hits++;titles++;}
      else if (body.has(term)) hits++;
    }
    if (!hits || hits<highest) continue;
    if (hits>highest) {highest=hits;best.length=0;}
    best.push({id,titles});
  }
  return best.sort((a,b)=>b.titles-a.titles).slice(0,3).map(row=>row.id);
}

export function createAsk(options) {
  return createReviewed(options,{name:'ASK',prompt,select});
}
