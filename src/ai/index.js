import {turnCheck,providerFailed} from './evidence.js';

// Providers are trusted host bindings. No discovery or automatic network access.
export function createAI(options = {}) {
  if (options.enabled !== true) return Object.freeze({
    available: false,
    async *stream() { yield 'AI is off.'; },
    async complete() { return 'AI is off.'; }
  });
  const {provider,memory,timeoutMs=30000} = options;
  if (typeof provider !== 'function') throw new TypeError('Expected an AI provider');
  if (memory !== undefined && (typeof memory?.begin !== 'function' || !(memory.signal instanceof AbortSignal)))
    throw new TypeError('Expected a scoped AI memory handle');
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 2147483647)
    throw new RangeError('Invalid timeout');

  async function* stream(messages, {signal,[providerFailed]:onProviderFailure} = {}) {
    if (!Array.isArray(messages) || !messages.length || messages.length > 32)
      throw new RangeError('Expected 1-32 messages');
    let input = messages.map(({role, content}) => {
      if (!['system','user','assistant'].includes(role) || typeof content !== 'string' || content.length > 8192)
        throw new TypeError('Invalid AI message');
      return {role, content};
    });
    let turn;
    if (memory) {
      memory.signal.throwIfAborted();
      signal?.throwIfAborted();
      turn = memory.begin(input);
      input = turn.messages;
    }
    // Use a private dependent signal so a listener on the host's signal
    // cannot suppress logout or cancellation during tool approval.
    if (signal || memory) signal = AbortSignal.any([signal,memory?.signal].filter(Boolean));
    const controller = new AbortController();
    const active = controller.signal;
    const cancel = () => controller.abort();
    signal?.throwIfAborted();
    signal?.addEventListener('abort', cancel, {once:true});
    const timer = setTimeout(() => controller.abort(new DOMException('AI timeout','TimeoutError')), timeoutMs);
    let wake;
    const stopped = new Promise(resolve => { wake = resolve; });
    active.addEventListener('abort', () => wake({done:true}), {once:true});
    let iterator, drained=false, generating=true;
    try {
      iterator = provider(input, {signal:active})[Symbol.asyncIterator]();
      let total = 0, reply = '';
      while (true) {
        generating=true;
        active.throwIfAborted();
        const step = await Promise.race([iterator.next(), stopped]);
        active.throwIfAborted();
        generating=false;
        // A provider may have yielded before an observer withdrew a grant.
        // Check here, after the await, and again when the stream drains.
        turnCheck(active)?.();
        if (step.done) { drained=true; break; }
        if (typeof step.value !== 'string' || (total += step.value.length) > 8192)
          throw new RangeError('Invalid or oversized AI reply');
        if (turn) reply += step.value;
        if (step.value) yield step.value;
      }
      // Only a drained, successful stream commits. Early return skips this.
      if (turn && reply.trim()) turn.commit(reply,turnCheck(active));
    } catch (error) {
      if (generating && !signal?.aborted && error?.name!=='AbortError' && !turnCheck(active))
        onProviderFailure?.();
      throw error;
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', cancel);
      cancel();
      if (!drained) {
        // Cleanup must not replace a cancellation or the original failure.
        try { Promise.resolve(iterator?.return?.()).catch(() => {}); }
        catch { /* synchronous iterator cleanup failed */ }
      }
    }
  }
  return Object.freeze({available:true, ...(memory && {memory}), stream, async complete(messages, options) {
    let result = '';
    for await (const chunk of stream(messages, options)) result += chunk;
    return result;
  }});
}
