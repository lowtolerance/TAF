import {TerminalSession} from '../session/index.js';
import {viewCapabilities} from '../session/capabilities.js';
import { bitmapSurface, graphicsMode } from './bitmap.js';
import { audioState } from '../services/audio-state.js';
import { makeCaps } from './caps.js';
import { identifyClient, identities, identity } from './registry.js';
import { filterReplies, probe } from './probe.js';
import { diagnosticSources, inputHandoffs, presentation } from '../session/presentation.js';

export { clients, identifyClient } from './registry.js';

const reports = new WeakMap();
const timings = new WeakMap();
const empty = Object.freeze({});
const choices = {color:[16,256,'truecolor'], encoding:['cp437','utf8'], mouse:['none','sgr','legacy'], cellArt:['native','balanced','solid']};

export function inspectClient(t) {
  if (reports.has(t)) return reports.get(t);
  const client = t.cells ? identity('cells','transport') : t.kind === 'web' ? identity('web','transport')
    : identities.get(t.caps) ?? identifyClient(t.caps?.term);
  return Object.freeze({client,status:'passive',features:empty});
}

// Saved text preferences never create an input or graphics grant.
export function clientCaps(base, preferences = {}) {
  for (const [key,value] of Object.entries(preferences)) {
    if (!Object.hasOwn(choices,key) || !choices[key].includes(value)) throw RangeError('Invalid client choice '+key);
  }
  const encoding = preferences.encoding ?? base.encoding;
  const classic = encoding === 'cp437';
  const changed = encoding !== base.encoding;
  const next = makeCaps(changed ? (classic ? 'ansi' : 'modern') : base.name, {
    ...base,
    ...(changed ? {encoding,name:classic ? 'ansi' : 'modern',boldBright:classic,avoidLastCell:classic} : {}),
    color:preferences.color ?? base.color,
    ...(preferences.cellArt && {cellArt:preferences.cellArt}),
  });
  if (preferences.mouse) next.mouse = preferences.mouse === base.mouse ? base.mouse : 'none';
  if (identities.has(base)) identities.set(next,identities.get(base));
  return next;
}

function resolve(caps, report, allow, preferences) {
  const {client,features:f} = report;
  // A new IDX1 negotiation supersedes any copied or preconfigured grant.
  if (Object.hasOwn(allow,'indexedGraphics') && caps.indexedGraphics)
    caps = {...caps,indexedGraphics:false};
  if (Object.hasOwn(allow,'renderInstructions') && caps.renderInstructions)
    caps = {...caps,renderInstructions:false,renderView:false};
  if (report.status !== 'complete') return clientCaps(caps,preferences);
  const next = {...caps};
  if (client.source === 'xtversion' && client.family === 'modern' && caps.encoding === 'utf8')
    next.color = 'truecolor';
  if (f.extendedPalette && next.color === 16) next.color = 256;
  if (allow.mouse && f.sgrMouse && next.mouse !== 'none') next.mouse = 'sgr';
  const result = clientCaps(next,preferences);
  if (result.encoding === 'utf8' && client.family !== 'mux') {
    if (allow.keyboard && f.focusTracking && f.kittyKeyboardFlags !== undefined)
      result.kittyKeyboard = true;
    if (allow.mouse && allow.pixelMouse && result.mouse==='sgr' && f.sgrMouse &&
        f.pixelMouse && f.cellWidth && f.cellHeight)
      Object.assign(result,{pixelMouse:true,cellWidth:f.cellWidth,cellHeight:f.cellHeight});
  }
  if (result.encoding !== 'cp437' && result.color !== 16 && client.family !== 'mux') {
    if (allow.indexedGraphics && f.indexedGraphics && !result.graphicsDisabled)
      result.indexedGraphics = true;
    if (allow.renderInstructions && f.renderInstructions && !result.graphicsDisabled)
      Object.assign(result,{renderInstructions:true,renderView:f.renderView === true});
    if (allow.kittyGraphics && f.kittyGraphics) {
      result.kittyGraphics = true;
      if (f.cellWidth && f.cellHeight) Object.assign(result,{cellWidth:f.cellWidth,cellHeight:f.cellHeight});
    }
    if (allow.sixel && f.sixel && f.cellWidth && f.cellHeight)
      Object.assign(result,{sixel:true,cellWidth:f.cellWidth,cellHeight:f.cellHeight});
  }
  identities.set(result,client);
  return result;
}

// Called synchronously at the top of onConnect. Until TerminalSession claims
// this handoff, the same listener holds typeahead even after the promise settles.
export async function detectClient(t, {timeoutMs = 400, allow = {}, choices:preferences = {}, plain = false} = {}) {
  if (t.cells || !t.caps || t.closed) throw TypeError('Expected an open byte transport');
  if (t.listenerCount?.('data') || inputHandoffs.has(t) || reports.has(t)) throw Error('Client input already in use');
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 2000) throw RangeError('Invalid negotiation timeout');
  if (typeof plain !== 'boolean' || Object.entries(allow).some(([k,v]) =>
    !['mouse','sixel','kittyGraphics','indexedGraphics','renderInstructions','keyboard','pixelMouse'].includes(k) || typeof v !== 'boolean')) throw TypeError('Invalid negotiation options');
  allow = {...allow};
  preferences = {...preferences};
  clientCaps(t.caps,preferences);
  const initial = inspectClient(t);
  const started = performance.now();
  let queryBytes = 0;
  // Only an explicit IDX1 request can probe a web byte client. Keep its
  // existing passive path for every other caller, including cell-only UIs.
  const web = t.kind === 'web';
  const indexed = allow.indexedGraphics === true && !t.caps.graphicsDisabled &&
    (preferences.encoding ?? t.caps.encoding) === 'utf8' && (preferences.color ?? t.caps.color) !== 16;
  const versionOnlyRequest = allow.indexedGraphics && !Object.keys(allow).some(k=>k!=='indexedGraphics' && allow[k]);
  const onlyVersion = indexed && (web || versionOnlyRequest);
  const skip = plain || ((web || versionOnlyRequest) && !indexed) ||
    (t.kind === 'stdio' && !t.interactive) ||
    (!web && ['mux','basic','virtual'].includes(initial.client.family));
  return new Promise((resolvePromise,reject) => {
    let held = [], bytes = 0, received = 0, decoder, timer, blocked = false, pending, report;
    const protocol = probe(initial.client,allow.kittyGraphics,send,() => finish('complete'),{indexed,onlyVersion});
    const filter = skip ? undefined : filterReplies(protocol.consume,output);
    function output(chunk) {
      if (t.closed) return;
      if (decoder) return decoder.write(chunk);
      bytes += Buffer.byteLength(chunk);
      if (bytes > 4096) return t.close();
      held.push(chunk);
    }
    function data(chunk) {
      if (t.closed) return;
      received += Buffer.byteLength(chunk);
      if (received > 16384) return t.close();
      if (filter) filter.write(chunk);
      else output(chunk);
    }
    function detach() {
      clearTimeout(timer);
      t.off('data',data);
      t.off('close',close);
      t.off('drain',drain);
      inputHandoffs.delete(t);
    }
    function close() {
      detach();
      filter?.reset();
      held = [];
      reject(Error('Disconnected during terminal negotiation'));
    }
    function finish(status) {
      if (t.closed) return;
      report ??= skip ? initial : protocol.stop(status);
      if (blocked) return;
      clearTimeout(timer);
      try { t.caps = resolve(t.caps,report,allow,preferences); }
      catch (error) { reject(error); t.close(); return; }
      reports.set(t,report);
      timings.set(t,{queryBytes,elapsedMs:Math.round(performance.now()-started)});
      resolvePromise(t.caps);
    }
    function drain() {
      if (!blocked) return;
      blocked = false;
      if (report) return finish(report.status);
      if (pending) send(pending.query,pending.arm);
    }
    function send(query,arm) {
      pending = {query,arm};
      // A response may arrive synchronously inside a write. Wait until we
      // know whether that write accepted the last byte of its output budget.
      queueMicrotask(() => {
        if (t.closed || blocked || report || !pending) return;
        const bytes = Buffer.from(pending.query);
        queryBytes += bytes.length;
        pending.arm();
        pending = undefined;
        blocked = true;
        try { if (t.write(bytes) !== false) drain(); }
        catch { t.close(); }
      });
    }
    inputHandoffs.set(t,{
      get report() { return report; },
      get ready() { return !!report && !blocked; },
      claim(target) {
        detach();
        decoder = target;
        for (const chunk of held) {
          if (t.closed) break;
          decoder.write(chunk);
        }
        held = [];
        if (!filter || report.status !== 'timeout' || t.closed) {
          filter?.end();
          return decoder;
        }
        filter.attach();
        return {
          write:filter.write,
          expireEscape() { filter.flush(); decoder.expireEscape?.(); },
          reset() { filter.reset(); decoder.reset(); },
        };
      },
    });
    t.on('data',data);
    t.on('close',close);
    t.on('drain',drain);
    if (skip) return finish('passive');
    timer = setTimeout(() => blocked ? t.close() : finish('timeout'),timeoutMs);
    protocol.start();
  });
}

// An application gets only the effective view. No raw replies, environment,
// identity, remote address, terminal controls or grants from parent apps.
export function capabilitiesFor(ui) {
  return viewCapabilities(ui);
}

// Copy only bounded, normalized evidence. AppViews share presentation metadata
// but never own a diagnostic source. Reading a report has no transport effects.
export function clientDiagnostics(session,audio) {
  const source = diagnosticSources.get(session);
  if (!source) throw TypeError('Expected a host terminal session');
  const {transport,pointer,traffic} = source;
  const {client,status,features} = inspectClient(transport);
  const output = presentation.get(session);
  const view = capabilitiesFor(session);
  const state = session.closed ? 'closed' : session.transferring ? 'transfer' : 'open';
  const reasons = [];
  if (state !== 'open') reasons.push(state);
  if (status !== 'complete') reasons.push(status);
  if (view.plain) reasons.push('plain');
  if (view.cells) reasons.push('cells');
  else if (view.encoding === 'cp437' || view.color === 16) reasons.push('classic');
  if (client.family === 'mux') reasons.push('multiplexer');
  if (view.linkQuality !== 'normal' && state === 'open') reasons.push(view.linkQuality);
  const graphics = state === 'open' && session.bitmapReady ? graphicsMode(output.graphics(),'auto') : 'text';
  if (graphics === 'text' && (features.kittyGraphics || features.sixel)) reasons.push('bitmap-unavailable');
  if (!view.keyPhases && features.kittyKeyboardFlags !== undefined) reasons.push('key-phases-unavailable');
  if (pointer === 'none' && (features.sgrMouse || features.mouse)) reasons.push('pointer-disabled');
  return Object.freeze({
    schema:1,state,
    client:Object.freeze({id:client.id,family:client.family,source:client.source}),
    negotiation:Object.freeze({status,...(timings.get(transport) ?? {queryBytes:0,elapsedMs:0})}),
    observed:Object.freeze({...features}),
    effective:Object.freeze({...view,pointerMode:pointer,graphics,
      ...(state==='open' && session.bitmapReady && output.graphics().indexedGraphics && {indexedGraphics:true}),
      activeGraphics:output.bitmap?.mode ?? output.scene?.mode ?? 'text',
      ...(output.scene && {scene:Object.freeze({state:output.scene.state,...output.scene.counters})}),
      maxFPS:state === 'open' ? view.maxFPS : 0,
      audio:audioState(view.plain ? undefined : audio)}),
    reasons:Object.freeze(reasons),
    counters:traffic ? Object.freeze({...session.diagnostics,...traffic}) : null,
  });
}

// Standard SSH/Telnet connection callback helper. Start input capture before
// yielding to the host. Existing passive adapters still support custom readers.
// Load the drawing encoder only for a client that said it can use it.
async function drawn(transport,rbi,options) {
  if (rbi) options.scene = await sceneFor(transport.caps);
}
/** For a host with its own session. Undefined unless detection granted RBI. */
export async function sceneFor(caps) {
  if (!caps?.renderInstructions) return;
  const {rbiSurface} = await import('./rbi.js');
  return rbiSurface({view:caps.renderView === true});
}

// rbi lets a client such as Relay draw the whole session from instructions.
export async function openRemoteSession(transport,{detect=true,timeoutMs,rbi=false,...options}={}) {
  if (!['ssh','telnet'].includes(transport?.kind) || transport.cells || typeof detect!=='boolean' || typeof rbi!=='boolean')
    throw TypeError('Expected SSH or Telnet bytes and boolean detect and rbi options');
  const {encoding,color} = transport.caps;
  if (detect && !options.plain && !options.bitmap && encoding==='utf8' && color!==16) {
    await detectClient(transport,{timeoutMs,allow:{kittyGraphics:true,sixel:true,renderInstructions:rbi}});
    options.bitmap = caps=>bitmapSurface(caps,'auto');
    await drawn(transport,rbi,options);
  }
  return new TerminalSession(transport,options);
}

// Local interactive hosts only. Register the single reader before yielding.
export async function openLocalSession(terminal,{detect=false,rbi=false,...options}={}) {
  if (terminal?.kind !== 'stdio') throw TypeError('Expected a local stdio transport');
  if (detect) {
    if (detect !== true || options.plain || options.bitmap) throw Error('Choose detection or a forced presentation.');
    const mouse = options.mouse === undefined;
    await detectClient(terminal,{allow:{
      kittyGraphics:true,sixel:true,keyboard:true,mouse,pixelMouse:mouse,renderInstructions:rbi===true,
    }});
    options.bitmap = caps=>bitmapSurface(caps,'auto');
    await drawn(terminal,rbi===true,options);
  }
  return new TerminalSession(terminal,options);
}
