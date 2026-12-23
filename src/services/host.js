import {createAudio} from './audio.js';

// One host-owned lifetime per launch. The host authenticates the principal
// and decides which providers to pass. Only services are delegated to the app.
export function createInvocation({tenant,user,app,generation,signal},providers={}) {
  if (![tenant,user,app].every(s=>typeof s==='string' && /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,63}$/.test(s)) ||
      !Number.isSafeInteger(generation) || generation<1) throw TypeError('Invalid invocation identity');
  const controller = new AbortController();
  const lifetime = signal ? AbortSignal.any([signal,controller.signal]) : controller.signal;
  lifetime.throwIfAborted();
  const identity = Object.freeze({tenant,user,app,generation,signal:lifetime});
  const services = Object.create(null);
  const dispose = ()=>controller.abort();
  try {
    for (const kind of ['preferences','data']) {
      if (providers[kind]) services[kind] = providers[kind].open({...identity,kind});
    }
    if (providers.interop) {
      const {hub,grants,publish,subscribe} = providers.interop;
      services.interop = hub.open({...identity,grants,publish,subscribe});
    }
    if (providers.audio) services.audio = createAudio({...providers.audio,signal:lifetime});
    lifetime.throwIfAborted();
  } catch (error) {
    dispose();
    throw error;
  }
  return Object.freeze({
    identity,services:Object.freeze(services),dispose,
    async run(work) {
      lifetime.throwIfAborted();
      const value = await work(identity);
      lifetime.throwIfAborted();
      return value;
    },
  });
}
