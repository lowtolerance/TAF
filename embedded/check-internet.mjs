// Optional public smoke tests. No credentials, no writes. Report each service
// independently so a refusal by one provider remains visible.
import {fetchJSON} from './portable-http.mjs';

let passed=0;
for (const [label,endpoint,expected] of [
  ['User array','https://jsonplaceholder.typicode.com/users|@a,2,-1,0:;t,20,0,0:0.name;t,20,0,1:1.address.city'],
  ['GitHub','https://api.github.com/repos/lowtolerance/TAF|stargazers_count'],
  ['JSONPlaceholder','https://jsonplaceholder.typicode.com/todos/1|id',1],
]) {
  try {
    const value=await fetchJSON(endpoint,AbortSignal.timeout(12000));
    if (expected!==undefined&&value!==expected) throw Error('Unexpected field value');
    console.log('Live HTTPS',label,'JSON passed',Array.isArray(value)?value.length+' fields':value);
    passed++;
  } catch (err) {
    console.warn('Live HTTPS',label,'failed',err);
  }
}
if (!passed) throw Error('No public API returned a valid field');
