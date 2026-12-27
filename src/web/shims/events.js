// Node's emitter as TAF uses it: ordered listeners, safe removal while emitting.
export class EventEmitter {
  #listeners = new Map();
  on(name,listener) { this.#listeners.set(name,[...this.#listeners.get(name) ?? [],listener]); return this; }
  off(name,listener) {
    const list = [...this.#listeners.get(name) ?? []], at = list.findLastIndex(item => item === listener || item.listener === listener);
    if (at >= 0) list.splice(at,1);
    this.#listeners.set(name,list);
    return this;
  }
  once(name,listener) {
    const run = (...args) => { this.off(name,run); listener.apply(this,args); };
    run.listener = listener;
    return this.on(name,run);
  }
  emit(name,...args) {
    const list = this.#listeners.get(name) ?? [];
    if (!list.length && name === 'error') throw args[0];
    for (const listener of list) listener.apply(this,args);
    return list.length > 0;
  }
  listenerCount(name) { return this.#listeners.get(name)?.length ?? 0; }
  removeAllListeners(name) { if (name === undefined) this.#listeners.clear(); else this.#listeners.delete(name); return this; }
  setMaxListeners() { return this; }
}
Object.assign(EventEmitter.prototype,{addListener:EventEmitter.prototype.on,removeListener:EventEmitter.prototype.off});
export function once(emitter,name) { return new Promise(resolve => emitter.once(name,(...args) => resolve(args))); }
export default EventEmitter;
