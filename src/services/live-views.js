import {randomUUID} from 'node:crypto';

const modes = ['pip','full'];

function snapshot(lines,revision) {
  const length = Array.isArray(lines) ? lines.length : 0;
  if (!Number.isInteger(length) || length<1 || length>24)
    throw TypeError('Expected 1–24 public lines');
  // Read the bounded data slots directly, never an app iterator or getter.
  const copy = [];
  for (let i=0;i<length;i++) copy.push(Object.getOwnPropertyDescriptor(lines,i)?.value);
  if (copy.some(line=>typeof line!=='string' || line.length>256 ||
      /[\p{Cc}\p{Cs}\p{Zl}\p{Zp}\p{Bidi_Control}]/u.test(line)) ||
      Buffer.byteLength(JSON.stringify(copy))>4096)
    throw TypeError('Expected at most 4 KiB of printable public lines');
  return Object.freeze({revision,lines:Object.freeze(copy)});
}

// The public event contains only a receiver-specific identifier. Never send a
// callback, game state, input method, terminal handle or privileged port.
export function liveViews({now,canView,visible,failed}) {
  function alive(feed) {
    const {source,lease} = feed;
    return source.feed===feed && source.lease===lease && now()<lease.until;
  }

  function eligible(p,feed,mode) {
    const {source,topic} = feed;
    if (!visible(p,source)) return false;
    try {
      const result = canView({tenant:p.tenant,topic,mode,
        viewer:{user:p.user,app:p.app},source:{user:source.user,app:source.app}});
      if (typeof result?.then==='function') Promise.resolve(result).catch(failed);
      return result===true;
    } catch { failed(); return false; }
  }

  function allowed(p,feed,mode) {
    return alive(feed) && eligible(p,feed,mode) && alive(feed);
  }

  function prepare(p,feed,listener,expiresAt) {
    if (!p.grants.has('watch') || !p.grants.has('spectate')) return;
    const choices = modes.filter(mode=>eligible(p,feed,mode));
    if (choices.length) return {feed,listener,expiresAt,modes:choices};
  }

  function permitted(p,offer) {
    if (p.listeners.get(offer.feed.topic)!==offer.listener || now()>=offer.expiresAt) return [];
    return offer.modes.filter(mode=>allowed(p,offer.feed,mode));
  }

  // Attach the token at dispatch, so undelivered events never reserve slots.
  function notice(p,offer,event) {
    offer.modes = Object.freeze(permitted(p,offer));
    if (!offer.modes.length) return;
    const token = randomUUID();
    p.offers ??= new Map();
    if (p.offers.size>=16) p.offers.delete(p.offers.keys().next().value);
    p.offers.set(token,offer);
    return Object.freeze({...event,view:Object.freeze({token,modes:offer.modes})});
  }

  function detach(view) {
    if (view.viewer.view===view) view.viewer.view = undefined;
    view.feed.views.delete(view);
  }

  function active(view) {
    const {viewer,feed,listener,mode} = view;
    return viewer.view===view && viewer.listeners.get(feed.topic)===listener &&
      allowed(viewer,feed,mode);
  }

  // Coalesce to one outstanding repaint even when the receiver is async.
  // A final invalidation lets it remove a revoked panel. Never queue data.
  function wake(view) {
    if (!view.onChange) return;
    if (view.pending) { view.dirty=true; return; }
    view.pending = true;
    setImmediate(async()=>{
      view.dirty = false;
      if (!active(view)) detach(view);
      try {
        const {onChange} = view;
        if (onChange && !view.viewer.closed) await onChange();
      } catch { failed(); }
      view.pending = false;
      if (view.dirty) wake(view);
    });
  }

  function revoke(view) {
    detach(view);
    wake(view);
  }

  function retain(p,offer) {
    offer.modes = permitted(p,offer);
    return offer.modes.length>0;
  }

  function reconcile(p) {
    if (p.feed && !alive(p.feed)) stop(p.feed);
    if (p.view && !active(p.view)) revoke(p.view);
    if (p.offers) for (const [token,offer] of p.offers) {
      if (!retain(p,offer)) p.offers.delete(token);
    }
  }

  function stop(feed) {
    if (feed.source.feed!==feed) return;
    feed.source.feed = undefined;
    feed.frame = undefined;
    for (const view of feed.views) revoke(view);
  }

  function close(p) {
    p.closed = true;
    p.offers?.clear();
    if (p.view) detach(p.view);
    if (p.feed) stop(p.feed);
  }

  function share(source,topic,send) {
    if (!source.lease || now()>=source.lease.until) throw Error('Presence required');
    const feed = {source,topic,lease:source.lease,views:new Set(),frame:snapshot([''],0)};
    // Validate publication rights and data before disturbing an existing feed.
    send(feed);
    if (source.feed) stop(source.feed);
    source.feed = feed;
    return Object.freeze({
      update(lines) {
        if (!alive(feed)) { stop(feed); return false; }
        feed.frame = snapshot(lines,feed.frame.revision+1);
        for (const view of feed.views) wake(view);
        return true;
      },
      close() { stop(feed); },
    });
  }

  function open(viewer,token,mode,onChange) {
    if (onChange!==undefined && typeof onChange!=='function') throw TypeError('Expected an invalidator');
    const offer = viewer.offers?.get(token);
    if (!offer) return;
    viewer.offers.delete(token);
    if (!permitted(viewer,offer).includes(mode)) return;
    // Preserve one active spectator per receiving invocation. A new acceptance
    // replaces the old one; changing presentation never replays the notice.
    if (viewer.view) revoke(viewer.view);
    const view = {viewer,feed:offer.feed,listener:offer.listener,mode,onChange};
    viewer.view = view;
    view.feed.views.add(view);
    function check() {
      if (active(view)) return true;
      if (viewer.view===view) revoke(view);
      return false;
    }
    return Object.freeze({
      read() {
        if (check()) return Object.freeze({mode:view.mode,...view.feed.frame});
      },
      setMode(next) {
        if (!check() || !offer.modes.includes(next) || !allowed(viewer,view.feed,next)) return false;
        if (view.mode!==next) { view.mode=next; wake(view); }
        return true;
      },
      close() {
        view.onChange = undefined;
        detach(view);
      },
    });
  }
  return {prepare,notice,share,open,retain,reconcile,close};
}
