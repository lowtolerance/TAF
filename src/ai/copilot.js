import {analyzeProject,findingSDK} from '../dev/copilot-analysis.js';
import {createVision} from './vision.js';
import {currentSDK} from '../dev/copilot-sdk.js';
export {analyzeProject};
export {resolveCopilotSDK,resolveProjectSDK} from '../dev/copilot-sdk.js';

// Compute a proposed buffer. Never write, evaluate or import caller code.
// Recheck the original finding against the current file before returning it.
export function previewFix(source,finding,sdk=findingSDK.get(finding)) {
  const original=findingSDK.get(finding);
  if (original && original!==sdk && (!currentSDK(original) || original.runtimeSha256!==sdk?.runtimeSha256 ||
      original.catalogSha256!==sdk?.catalogSha256))
    throw Error('Refresh the proposed fix');
  const {line,fix}=finding??{};
  if (!Number.isSafeInteger(line) || line<1 || !fix ||
      !analyzeProject({source,sdk}).some(f=>f.line===line && f.fix &&
        f.fix.before===fix.before && f.fix.after===fix.after)) throw Error('Refresh the proposed fix');
  const parts=source.split(/(\r\n|\r|\n)/);
  if (parts[2*line-2]!==fix.before || /[\r\n]/.test(fix.after)) throw Error('Refresh the proposed fix');
  parts[2*line-2]=fix.after;
  return parts.join('');
}

// Use A9's immutable, single-use review and its cited, read-only replies.
// Never include a raw compiler log, the capture, paths or suggested diffs.
export function createCopilot(options) {
  const session=createVision(options);
  const targets=new WeakMap();
  function inspect(input={},range) {
    session.discard();
    session.signal.throwIfAborted();
    const {source='',question=''}=input;
    const findings=analyzeProject(input);
    const rows=findings.map(f=>(f.line?'Source '+f.line+' / ':'')+f.title+' / '+f.detail);
    if (range!==undefined) {
      const {first,last}=range??{};
      const lines=source.split(/\r\n|\n|\r/);
      if (!Number.isSafeInteger(first) || !Number.isSafeInteger(last) || first<1 || last<first ||
          last-first>=8 || last>lines.length) throw RangeError('Select 1 to 8 existing source lines');
      const selected=lines.slice(first-1,last).map((s,i)=>'Source '+(first+i)+' | '+s);
      if (selected.some(s=>s.length>300)) throw RangeError('Selected source line is too long');
      rows.unshift(...selected);
    }
    if (!rows.length) rows.push('No matching local TAF rule. Check the public API or provide a diagnostic.');
    // The display lists every excerpt the provider will see. The capture and
    // fix stay local even when a source range has been explicitly selected.
    const review=session.inspect({kind:'document',text:rows.join('\n')},question);
    if (input.sdk!==undefined) targets.set(review,input.sdk);
    return {findings,review};
  }
  async function explain(review,options) {
    const check=()=>{
      if (!currentSDK(targets.get(review))) throw Object.assign(Error('VISION_STALE'),{code:'VISION_STALE'});
    };
    check();
    const result=await session.explain(review,options);
    check();
    return result;
  }
  return Object.freeze({...session,inspect,explain,get available(){return session.available;}});
}
