import {viewCapabilities} from '../session/capabilities.js';
import { applicationScopes } from './scope.js';
import { watchService } from '../services/observation.js';
import { presentation, activeMotion } from '../session/presentation.js';
import { Disconnected } from '../session/index.js';

const running = new WeakSet();

// Apps are trusted functions, not a sandbox. A child is awaited like a dialog.
// Only explicitly granted services cross the app boundary.
export async function runApp(session, app, services = {}) {
  if (session.closed) throw new Disconnected();
  if (running.has(session) || session.reading || session.transferring) throw new Error('Session already in use');
  running.add(session);

  async function enter(fn, grants, parentSignal) {
    const scope = new AbortController();
    const external = applicationScopes.get(fn);
    const signal = AbortSignal.any(external ? [parentSignal, scope.signal, external] : [parentSignal, scope.signal]);
    signal.throwIfAborted();
    // A view normally passes the same lifetime signal to every idle read.
    // Share its composite only inside this app, without retaining old callers.
    const readSignals = new WeakMap();
    let suspended = false;
    function active() {
      signal.throwIfAborted();
      if (suspended) throw new Error('Application suspended');
    }
    const output = presentation.get(session);
    output?.resetReader?.();
    const view = Object.freeze({
      signal, services:Object.freeze({...grants}),
      get capabilities() { active(); return viewCapabilities(view); },
      get reducedMotion() { return !!output?.reduced; },
      get screen() { active(); return session.screen; },
      get cols() { return session.cols; },
      get rows() { return session.rows; },
      get inputPending() { active(); return session.queue.length > 0; },
      get canCheckpoint() {
        return !signal.aborted && !suspended && !session.reading && !session.transferring &&
          !output?.mouse?.active && !session.queue.length;
      },
      flush() { active(); session.flush(); },
      openPointer(options) {
        active();
        return output?.mouse?.open(signal, active, options?.drag === true);
      },
      key(ms, cancel) {
        active();
        if (!cancel) return session.key(ms, signal);
        let combined = readSignals.get(cancel);
        if (!combined) {
          combined = AbortSignal.any([signal, cancel]);
          readSignals.set(cancel, combined);
        }
        return session.key(ms, combined);
      },
      async push(child, childServices = {}) {
        active();
        if (session.reading || session.transferring) throw new Error('Finish input or transfer before opening a child');
        const s = session.screen;
        const saved = s.snapshot(), cursor = {...s.cursor};
        const motion = activeMotion.get(view);
        motion?.suspend();
        const resumePointer = output?.mouse?.suspend();
        suspended = true;
        try {
          return await enter(child, childServices, signal);
        } finally {
          suspended = false;
          if (!signal.aborted) {
            output?.resetReader?.();
            if (s.cols === saved.cols && s.rows === saved.rows) {
              s.restore(saved);
              s.cursor = cursor;
            } else {
              s.clear();
              s.hideCursor();
            }
            s.invalidate();
            resumePointer?.();
            motion?.resume();
          }
        }
      },
    });
    presentation.set(view,output);
    const observer = output?.debug;
    // An unobserved caller sharing a grant also makes attribution ambiguous.
    // Keep ownership tied to the app scope even if a recorder detaches early.
    const releaseEvents = watchService(view.services.interop,observer?.service);
    const releaseAudio = watchService(view.services.audio,observer?.service);
    observer?.enter();
    try {
      const result = await fn(view);
      active();
      return result;
    } catch (error) {
      if (!(error instanceof Disconnected) && !signal.aborted) observer?.fault('application');
      throw error;
    } finally {
      scope.abort();
      releaseEvents?.();
      releaseAudio?.();
      observer?.leave();
    }
  }

  try { return await enter(app, services, session.signal); }
  finally { running.delete(session); }
}

export { createLiveResource, createLiveApp, readJsonFile, watchJsonFile } from './live.js';
export { createAppRegistry, createUpdateManager } from './migration.js';

// Return a fresh entry for runApp/ui.push so ending one caller's grant also
// interrupts nested reads. Never change another binding of the same function.
export function scopeApplication(app,signal) {
  if (typeof app!=='function' || !(signal instanceof AbortSignal))
    throw TypeError('Expected an application and an AbortSignal.');
  const inherited=applicationScopes.get(app);
  const scoped=ui=>app(ui);
  applicationScopes.set(scoped,inherited ? AbortSignal.any([inherited,signal]) : signal);
  return scoped;
}
