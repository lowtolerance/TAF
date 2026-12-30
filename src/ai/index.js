// Providers are trusted host bindings. No discovery, network or global state.
export function createAI({enabled = false, provider, memory, timeoutMs = 30000} = {}) {
  if (enabled !== true) return Object.freeze({
    available: false,
    async *stream() { yield 'AI is off.'; },
    async complete() { return 'AI is off.'; }
  });
  if (typeof provider !== 'function') throw new TypeError('Expected an AI provider');
  if (memory !== undefined && (typeof memory?.begin !== 'function' || !(memory.signal instanceof AbortSignal)))
    throw new TypeError('Expected a scoped AI memory handle');
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 2147483647)
    throw new RangeError('Invalid timeout');

  async function* stream(messages, {signal} = {}) {
    if (!Array.isArray(messages) || !messages.length || messages.length > 32)
      throw new RangeError('Expected 1-32 messages');
    let input = messages.map(({role, content}) => {
      if (!['system','user','assistant'].includes(role) || typeof content !== 'string' || content.length > 8192)
        throw new TypeError('Invalid AI message');
      return {role, content};
    });
    let turn;
    if (memory) {
      signal = signal ? AbortSignal.any([memory.signal,signal]) : memory.signal;
      signal.throwIfAborted();
      turn = memory.begin(input);
      input = turn.messages;
    }
    const controller = new AbortController();
    const active = controller.signal;
    const cancel = () => controller.abort();
    signal?.throwIfAborted();
    signal?.addEventListener('abort', cancel, {once:true});
    const timer = setTimeout(() => controller.abort(new DOMException('AI timeout','TimeoutError')), timeoutMs);
    let wake;
    const stopped = new Promise(resolve => { wake = resolve; });
    active.addEventListener('abort', () => wake({done:true}), {once:true});
    let iterator;
    try {
      iterator = provider(input, {signal:active})[Symbol.asyncIterator]();
      let total = 0, reply = '';
      while (true) {
        active.throwIfAborted();
        const step = await Promise.race([iterator.next(), stopped]);
        active.throwIfAborted();
        if (step.done) break;
        if (typeof step.value !== 'string' || (total += step.value.length) > 8192)
          throw new RangeError('Invalid or oversized AI reply');
        if (turn) reply += step.value;
        if (step.value) yield step.value;
      }
      // Only a drained, successful stream commits. Early return skips this.
      if (turn && reply.trim()) turn.commit(reply);
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', cancel);
      cancel();
      Promise.resolve(iterator?.return?.()).catch(() => {});
    }
  }
  return Object.freeze({available:true, ...(memory && {memory}), stream, async complete(messages, options) {
    let result = '';
    for await (const chunk of stream(messages, options)) result += chunk;
    return result;
  }});
}
