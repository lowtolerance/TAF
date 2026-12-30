import {rowKey,touchKeys} from './touch.js';

const arrows = {up:'▲',left:'◄',right:'►',down:'▼'};

// Accept the same plain key records as the shortcut row. Copy the data before
// mounting, without evaluating accessors or passing app values into markup.
export function touchPadConfig(value) {
  if (!value || typeof value!=='object' || Array.isArray(value)) return;
  const buttons=touchKeys(Object.getOwnPropertyDescriptor(value,'buttons')?.value);
  const extra=Object.getOwnPropertyDescriptor(value,'system');
  const system=!extra || (Array.isArray(extra.value) && !extra.value.length) ? [] : touchKeys(extra.value);
  if (!buttons || buttons.length>4 || !system || system.length>2) return;
  const used=new Set(Object.keys(arrows));
  for (const {key} of [...buttons,...system]) {
    if (used.has(key)) return;
    used.add(key);
  }
  return {buttons,system};
}

export function renderTouchPad(row,{buttons,system}) {
  const create=tag=>row.ownerDocument.createElement(tag);
  function group(name,label,keys) {
    const node=create('div');
    node.dataset.taf=name;
    node.setAttribute('role','group');
    node.setAttribute('aria-label',label);
    for (const {key,label} of keys) {
      const button=create('button');
      button.type='button';
      button.dataset.tafKey=key;
      button.textContent=label;
      if (name==='dpad') button.setAttribute('aria-label',key);
      node.append(button);
    }
    return node;
  }
  const dpad=group('dpad','Move',Object.entries(arrows).map(([key,label])=>({key,label})));
  const actions=group('actions','Actions',buttons);
  const groups=[dpad,actions];
  if (system.length) groups.push(group('system','Menu',system));
  row.replaceChildren(...groups);
  return groups;
}

// Eight equal sectors. Normalize each axis so the four exact diagonals still
// work on a non-square pad. Only the center is neutral during a long slide.
const sectors=[['right'],['right','down'],['down'],['left','down'],['left'],['left','up'],['up'],['right','up']];
function direction(node,event) {
  const {left,top,width,height}=node.getBoundingClientRect();
  if (!width || !height) return [];
  const x=(event.clientX-left)*2/width-1, y=(event.clientY-top)*2/height-1;
  if (Math.hypot(x,y)<.18) return [];
  return sectors[(Math.round(Math.atan2(y,x)*4/Math.PI)+8)%8];
}

// The host may restyle or move each action. Use its actual box for hits
// instead of assuming a particular size or fixed button arrangement.
function face(node,event) {
  let nearest, distance=.72;
  for (const button of node.children) {
    const {left,top,width,height}=button.getBoundingClientRect();
    if (!width || !height) continue;
    const x=(event.clientX-left)/width-.5, y=(event.clientY-top)/height-.5;
    const d=Math.hypot(x,y);
    if (d<distance) { nearest=button.dataset.tafKey; distance=d; }
  }
  return nearest ? [nearest] : [];
}

export function bindTouchPad(groups,physical,visible,send,focus,signal) {
  const buttons=new Map(), contacts=new Map(), counts=new Map();
  const on=(node,type,fn)=>node.addEventListener(type,fn,{signal});
  const source=key=>({code:'touch-pad:'+key});
  let revision;
  // Give each logical key one physical source, independent of the number of
  // thumbs on it. Sliding from Right to Up-Right must not re-press Right.
  function change(contact,next) {
    for (const key of contact.keys) if (!next.includes(key)) {
      const count=counts.get(key)-1;
      if (count) counts.set(key,count);
      else {
        counts.delete(key);
        delete buttons.get(key).dataset.held;
        physical.up(source(key));
      }
    }
    for (const key of next) if (!contact.keys.includes(key)) {
      const count=counts.get(key) ?? 0;
      counts.set(key,count+1);
      if (!count) {
        buttons.get(key).dataset.held='true';
        physical.down(source(key),rowKey(key));
      }
    }
    contact.keys=next;
  }
  function reset() {
    for (const key of counts.keys()) delete buttons.get(key).dataset.held;
    counts.clear();
    contacts.clear();
  }
  // An imperative child or a menu may now own input. Retire every old
  // contact before a second thumb can claim the same key in the new view.
  function syncOwner() {
    const next=visible()?.actionRevision;
    if (next===revision) return;
    revision=next;
    for (const key of counts.keys()) physical.up(source(key));
    reset();
  }
  for (const group of groups) {
    const read=group.dataset.taf==='dpad' ? direction : face;
    for (const button of group.children) {
      const key=button.dataset.tafKey;
      buttons.set(key,button);
      // Native buttons cover keyboard and assistive clicks. Ignore the
      // click that follows pointerup, including a zero-detail touch click.
      on(button,'click',event=>{
        if (event.pointerType || event.detail) return;
        focus();
        send({type:'keys',keys:[rowKey(key)]});
      });
    }
    on(group,'contextmenu',event=>event.preventDefault());
    on(group,'pointerdown',event=>{
      if (event.button!==0) return;
      event.preventDefault();
      syncOwner();
      const id=event.pointerId;
      if (contacts.has(id) || contacts.size>=10) return;
      focus();
      group.setPointerCapture(id);
      const contact={group,keys:[]};
      contacts.set(id,contact);
      change(contact,read(group,event));
    });
    function end({pointerId:id}) {
      const contact=contacts.get(id);
      if (contact?.group!==group) return;
      contacts.delete(id);
      change(contact,[]);
    }
    on(group,'pointermove',event=>{
      syncOwner();
      const contact=contacts.get(event.pointerId);
      if (contact?.group!==group) return;
      change(contact,read(group,event));
    });
    for (const name of ['pointerup','pointercancel','lostpointercapture']) on(group,name,end);
  }
  return {reset};
}
