import {cellAt} from './responsive.js';

// Controls are data, never HTML, event names or commands. Reject the whole
// row on a bad entry so a partial row cannot strand the user in a menu.
const named = new Set(['space','enter','escape','tab','backtab','backspace','insert','delete',
  'left','right','up','down','home','end','pageup','pagedown',...Array.from({length:12},(_,i)=>'f'+(i+1))]);
export function touchKeys(value) {
  if (!Array.isArray(value) || !value.length || value.length>8) return;
  const keys = [], seen = new Set();
  for (let i=0;i<value.length;i++) {
    const item=Object.getOwnPropertyDescriptor(value,i)?.value;
    if (!item || typeof item!=='object') return;
    const key=Object.getOwnPropertyDescriptor(item,'key')?.value;
    const label=Object.getOwnPropertyDescriptor(item,'label')?.value;
    if (typeof key!=='string' || key.length>9 || (!named.has(key) && !/^[!-~]$/.test(key)) || seen.has(key) ||
        typeof label!=='string' || label.length>16 || !label.trim() || /[\p{Cc}\p{Bidi_Control}\p{Cs}\p{Zl}\p{Zp}]/u.test(label)) return;
    seen.add(key);
    keys.push({key,label});
  }
  return keys;
}

export function rowKey(name) {
  if (name==='space') return {name:'char',ch:' '};
  if (name==='backtab') return {name,shift:true};
  return name.length===1 ? {name:'char',ch:name} : {name};
}

// Share the keyboard's logical holds and action revision. A pointer cancel
// releases only its own source. Blur cancels the complete input owner.
export function keyPad(physical,send,focus,signal) {
  const held = new Map();
  function reset() {
    for (const button of held.values()) delete button.dataset.held;
    held.clear();
  }
  function bind(button,key) {
    const on = (name,listener)=>button.addEventListener(name,listener,signal ? {signal} : undefined);
    const code = id=>'pad:'+id;
    on('pointerdown',event=>{
      if (event.button!==0) return;
      event.preventDefault();
      const id=event.pointerId;
      if (held.size>=2 || held.has(id)) return;
      focus();
      button.setPointerCapture(id);
      button.dataset.held='true';
      held.set(id,button);
      physical.down({code:code(id)},key);
    });
    function end({pointerId:id}) {
      if (held.get(id)!==button) return;
      held.delete(id);
      if (![...held.values()].includes(button)) delete button.dataset.held;
      physical.up({code:code(id)});
    }
    for (const type of ['pointerup','pointercancel','lostpointercapture']) on(type,end);
    // An assistive or keyboard click has no preceding pointer event.
    on('click',event=>{
      // Touch-generated clicks can also carry detail=0 in Chromium.
      if (event.pointerType || event.detail) return;
      focus();
      send({type:'keys',keys:[key]});
    });
  }
  return {bind,reset};
}

// Only the host can deliver events. Give each app a read-only subscription,
// never a browser pointer ID, page position, DOM event or input capability.
export function touchInput() {
  const held=new Map(), listeners=new Set();
  const service=Object.freeze({subscribe(fn) {
    if (typeof fn!=='function') throw TypeError('Expected a touch listener');
    listeners.add(fn);
    return ()=>listeners.delete(fn);
  }});
  function receive({id,phase,col,row}) {
    if (id!==0 && id!==1 || !['down','move','up','cancel'].includes(phase)) return;
    if (phase==='down' ? held.has(id) : !held.has(id)) return;
    const event=Object.freeze({id,phase,col,row});
    if (phase==='up' || phase==='cancel') held.delete(id);
    else held.set(id,event);
    for (const fn of [...listeners]) fn(event);
  }
  function cancel() {
    for (const event of held.values()) receive({...event,phase:'cancel'});
  }
  return {service,receive,cancel,close(){ cancel(); listeners.clear(); }};
}

// Two stable slots per canvas. Ignore extra contacts until a fresh down.
// Match the visible cell grid used for mouse reports, including fractional DPR.
export function bindTouch(canvas,visible,send,{signal}={}) {
  const held=new Map();
  const on=(type,listener)=>canvas.addEventListener(type,listener,signal ? {signal} : undefined);
  const emit=(contact,phase)=>send({type:'touch',event:{...contact,phase}});
  function finish(pointerId,phase,point) {
    const contact=held.get(pointerId);
    if (!contact) return;
    held.delete(pointerId);
    emit(point ? {...contact,...point} : contact,phase);
  }
  on('pointerdown',event=>{
    const frame=visible();
    if (event.pointerType!=='touch' || !frame?.multiTouch) return;
    event.preventDefault();
    if (held.size>=2 || held.has(event.pointerId)) return;
    const point=cellAt(canvas,event,frame);
    if (!point) return;
    const id=held.values().next().value?.id===0 ? 1 : 0;
    const contact={id,...point};
    canvas.focus({preventScroll:true});
    canvas.setPointerCapture(event.pointerId);
    held.set(event.pointerId,contact);
    emit(contact,'down');
  });
  for (const type of ['pointermove','pointerup','pointercancel','lostpointercapture']) on(type,event=>{
    const contact=held.get(event.pointerId);
    if (!contact) return;
    const frame=visible();
    const point=frame?.multiTouch && cellAt(canvas,event,frame);
    if (!point || type==='pointercancel' || type==='lostpointercapture') return finish(event.pointerId,'cancel');
    if (type==='pointerup') return finish(event.pointerId,'up',point);
    if (point.col===contact.col && point.row===contact.row) return;
    Object.assign(contact,point);
    emit(contact,'move');
  });
  return ()=>{ for (const id of held.keys()) finish(id,'cancel'); };
}
