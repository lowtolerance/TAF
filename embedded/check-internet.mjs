// Optional public smoke test. No GitHub credentials, no repository writes.
import {fetchJSON} from './portable-http.mjs';

const endpoint='https://api.github.com/repos/lowtolerance/TAF|stargazers_count';
const value=await fetchJSON(endpoint,AbortSignal.timeout(12000));
console.log('Live HTTPS GitHub repository JSON passed',value,'stars');
