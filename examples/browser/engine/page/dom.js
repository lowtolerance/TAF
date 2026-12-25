// The browser as a page script sees it: documents, events, timers, requests and
// storage. This file runs inside the sealed engine, never in Node. Its only way
// out is host(op, value), which the worker answers. It is a plain script that
// receives html and css, the browser's own parsers.
(function(html,css,host,bytesHost,boot) {
'use strict';
const call = (op,value)=>{ const r = host(op,JSON.stringify(value ?? null)); return r === undefined ? undefined : JSON.parse(r); };
const report = error=>{ try { call('log',['error',String(error?.stack && error?.message ? error.name+': '+error.message+'\n'+error.stack : error).slice(0,2000)]); } catch { /* nothing left to say */ } };
const HTML_NS = 'http://www.w3.org/1999/xhtml', SVG_NS = 'http://www.w3.org/2000/svg', MATH_NS = 'http://www.w3.org/1998/Math/MathML';
let serial = 0, dirty = true, location, viewport = boot.viewport;
const touch = ()=>{ dirty = true; };
const names = new Map();

class DOMException extends Error { constructor(message = '',name = 'Error') { super(message); Object.defineProperty(this,'name',{value:name}); } }

// ---- events -------------------------------------------------------------------

class Event {
  constructor(type,init = {}) {
    this.type = String(type); this.bubbles = !!init.bubbles; this.cancelable = !!init.cancelable; this.composed = !!init.composed;
    this.target = this.currentTarget = this.srcElement = null; this.defaultPrevented = false; this.eventPhase = 0; this.timeStamp = performance.now(); this.isTrusted = false;
  }
  preventDefault() { if (this.cancelable) this.defaultPrevented = true; }
  stopPropagation() { this._stop = true; }
  stopImmediatePropagation() { this._stop = this._now = true; }
  get cancelBubble() { return !!this._stop; } set cancelBubble(v) { if (v) this._stop = true; }
  get returnValue() { return !this.defaultPrevented; } set returnValue(v) { if (v === false) this.preventDefault(); }
  composedPath() { return this._path ?? []; }
  initEvent(type,bubbles,cancelable) { this.type = type; this.bubbles = !!bubbles; this.cancelable = !!cancelable; }
}
Object.assign(Event,{NONE:0,CAPTURING_PHASE:1,AT_TARGET:2,BUBBLING_PHASE:3});
const eventClass = (name,Base,fields)=>names[name] = {[name]:class extends Base {
  constructor(type,init = {}) { super(type,init); for (const k in fields) this[k] = init[k] ?? fields[k]; }
}}[name];
const CustomEvent = eventClass('CustomEvent',Event,{detail:null});
CustomEvent.prototype.initCustomEvent = function(t,b,c,d) { this.initEvent(t,b,c); this.detail = d; };
const UIEvent = eventClass('UIEvent',Event,{view:null,detail:0});
const keysHeld = {ctrlKey:false,shiftKey:false,altKey:false,metaKey:false};
const MouseEvent = eventClass('MouseEvent',UIEvent,{...keysHeld,button:0,buttons:0,clientX:0,clientY:0,screenX:0,screenY:0,pageX:0,pageY:0,offsetX:0,offsetY:0,relatedTarget:null});
const PointerEvent = eventClass('PointerEvent',MouseEvent,{pointerId:1,pointerType:'mouse',isPrimary:true,width:1,height:1,pressure:0});
const KeyboardEvent = eventClass('KeyboardEvent',UIEvent,{...keysHeld,key:'',code:'',keyCode:0,which:0,charCode:0,repeat:false,isComposing:false,location:0});
for (const E of [MouseEvent,KeyboardEvent]) E.prototype.getModifierState = function(k) { return !!this[k.toLowerCase()+'Key']; };
const InputEvent = eventClass('InputEvent',UIEvent,{data:null,inputType:'',isComposing:false});
const FocusEvent = eventClass('FocusEvent',UIEvent,{relatedTarget:null});
const SubmitEvent = eventClass('SubmitEvent',Event,{submitter:null});
const extra = {};
for (const [name,fields] of Object.entries({ErrorEvent:{message:'',filename:'',lineno:0,colno:0,error:null},PromiseRejectionEvent:{promise:null,reason:null},PopStateEvent:{state:null},HashChangeEvent:{oldURL:'',newURL:''},MessageEvent:{data:null,origin:'',lastEventId:'',source:null,ports:[]},ProgressEvent:{lengthComputable:false,loaded:0,total:0},StorageEvent:{key:null,oldValue:null,newValue:null,url:''},AnimationEvent:{animationName:''},TransitionEvent:{propertyName:''},PageTransitionEvent:{persisted:false},CloseEvent:{code:1000,reason:'',wasClean:true},ClipboardEvent:{clipboardData:null},DragEvent:{dataTransfer:null},WheelEvent:{deltaX:0,deltaY:0,deltaMode:0},TouchEvent:{touches:[],changedTouches:[]},BeforeUnloadEvent:{},CompositionEvent:{data:''},ToggleEvent:{oldState:'',newState:''},MediaQueryListEvent:{matches:false,media:''},SecurityPolicyViolationEvent:{}})) extra[name] = eventClass(name,name === 'WheelEvent' || name === 'DragEvent' ? MouseEvent : Event,fields);

function run(target,event,entry) {
  const fn = entry.listener;
  try {
    const out = typeof fn === 'function' ? fn.call(event.currentTarget,event) : fn?.handleEvent?.(event);
    if (entry.attribute && out === false) event.preventDefault();
  } catch (error) { report(error); if (event.type !== 'error') fire(globalThis,new extra.ErrorEvent('error',{message:String(error?.message ?? error),error,cancelable:true})); }
}
function invoke(target,event,capture) {
  const list = target._on?.get(event.type);
  if (!list) return;
  event.currentTarget = target;
  for (const entry of [...list]) {
    if (event._now) return;
    if (entry.gone || (capture !== undefined && entry.capture !== capture)) continue;
    if (entry.once) { entry.gone = true; list.splice(list.indexOf(entry),1); }
    run(target,event,entry);
  }
}
function fire(target,event) {
  event.target = event.srcElement = target;
  event._stop = event._now = false;
  const path = [target];
  if (target instanceof Node) {
    for (let n = target._parent ?? target._host; n; n = n._parent ?? n._host) path.push(n);
    if (path.at(-1) === document && event.type !== 'load') path.push(globalThis);
  }
  event._path = path;
  for (const n of path) if (n._attributes) attributeHandler(n,event.type);
  event.eventPhase = 1;
  for (let i = path.length-1; i > 0 && !event._stop; i--) invoke(path[i],event,true);
  if (!event._stop) { event.eventPhase = 2; invoke(target,event,true); if (!event._now) invoke(target,event,false); }
  event.eventPhase = 3;
  if (event.bubbles) for (let i = 1; i < path.length && !event._stop; i++) invoke(path[i],event,false);
  event.eventPhase = 0;
  event.currentTarget = null;
  return !event.defaultPrevented;
}
const listening = {
  addEventListener(type,listener,options) {
    if (!listener) return;
    const target = this ?? globalThis, o = typeof options === 'object' && options ? options : {capture:!!options};
    if (o.signal?.aborted) return;
    if (!target._on) Object.defineProperty(target,'_on',{value:new Map(),configurable:true});
    if (!target._on.has(type)) target._on.set(type,[]);
    const list = target._on.get(type), capture = !!o.capture;
    if (list.some(e=>e.listener === listener && e.capture === capture)) return;
    list.push({listener,capture,once:!!o.once});
    if (CLICKS.has(type)) touch();
    o.signal?.addEventListener('abort',()=>target.removeEventListener(type,listener,capture));
  },
  removeEventListener(type,listener,options) {
    const list = (this ?? globalThis)._on?.get(type), capture = typeof options === 'object' && options ? !!options.capture : !!options;
    const i = list?.findIndex(e=>e.listener === listener && e.capture === capture) ?? -1;
    if (i >= 0) { list[i].gone = true; list.splice(i,1); }
  },
  dispatchEvent(event) { return fire(this ?? globalThis,event); },
};
const CLICKS = new Set(['click','mousedown','mouseup','pointerdown','pointerup','touchstart']);
class EventTarget {}
Object.assign(EventTarget.prototype,listening);
for (const k in listening) Object.defineProperty(EventTarget.prototype,k,{enumerable:false});
function handlers(proto,types) {
  for (const type of types) Object.defineProperty(proto,'on'+type,{configurable:true,enumerable:true,
    get() { return this._handlers?.[type]?.listener ?? null; },
    set(fn) {
      const target = this ?? globalThis;
      if (!target._handlers) Object.defineProperty(target,'_handlers',{value:{}});
      const old = target._handlers[type];
      if (typeof fn !== 'function') { if (old) { const l = target._on.get(type); l?.splice(l.indexOf(old),1); delete target._handlers[type]; } return; }
      if (old) { old.listener = fn; return; }
      target.addEventListener(type,fn);
      const entry = target._on.get(type).find(e=>e.listener === fn && !e.capture);
      entry.attribute = true;
      target._handlers[type] = entry;
    }});
}
const TYPES = 'click dblclick mousedown mouseup mousemove mouseover mouseout mouseenter mouseleave contextmenu wheel pointerdown pointerup pointermove pointerover pointerout pointerenter pointerleave pointercancel touchstart touchend touchmove touchcancel keydown keyup keypress input change beforeinput submit reset invalid focus blur focusin focusout load error abort scroll select toggle close cancel drag dragstart dragend dragenter dragleave dragover drop copy cut paste animationstart animationend animationiteration transitionend transitionstart loadstart loadend progress play pause ended canplay timeupdate resize'.split(' ');
// onclick="..." in markup compiles the first time its event arrives.
function attributeHandler(node,type) {
  const code = node._attributes['on'+type];
  if (code === undefined || !boot.inline) return;
  node._compiled ??= {};
  if (node._compiled[type] === code) return;
  node._compiled[type] = code;
  try { node['on'+type] = new Function('event','with (this.ownerDocument) with (this) {'+code+'\n}'); } catch (error) { report(error); }
}

// ---- nodes --------------------------------------------------------------------

class NodeList extends Array { static get [Symbol.species]() { return Array; } item(i) { return this[i] ?? null; } namedItem(n) { return this.find(e=>e.id === n || e.getAttribute?.('name') === n) ?? null; } }
const list = items=>{ const out = new NodeList(); for (const n of items) out.push(n); return out; };
const observers = new Set();
let records = false;
function record(target,type,detail) {
  touch();
  if (!observers.size) return;
  for (const o of observers) for (const [node,options] of o._targets) {
    if (node !== target && !(options.subtree && node.contains(target))) continue;
    if (type === 'attributes' ? !options.attributes || (options.attributeFilter && !options.attributeFilter.includes(detail.attributeName)) : !options[type]) continue;
    o._records.push({type,target,addedNodes:list([]),removedNodes:list([]),previousSibling:null,nextSibling:null,attributeName:null,attributeNamespace:null,oldValue:null,...detail});
    if (!records) { records = true; queueMicrotask(deliver); }
    break;
  }
}
function deliver() {
  records = false;
  for (const o of [...observers]) { const r = o.takeRecords(); if (r.length) try { o._callback(r,o); } catch (error) { report(error); } }
}
class MutationObserver {
  constructor(callback) { this._callback = callback; this._targets = new Map(); this._records = []; }
  observe(node,options = {}) { const o = {...options}; if ((o.attributeOldValue || o.attributeFilter) && o.attributes === undefined) o.attributes = true; if (o.characterDataOldValue && o.characterData === undefined) o.characterData = true; this._targets.set(node,o); observers.add(this); }
  disconnect() { this._targets.clear(); this._records = []; observers.delete(this); }
  takeRecords() { return this._records.splice(0); }
}

class Node extends EventTarget {
  constructor() {
    super();
    this._id = ++serial;
    this._parent = this._first = this._last = this._next = this._before = null;
  }
  get parentNode() { return this._parent; }
  get parentElement() { return this._parent instanceof Element ? this._parent : null; }
  get firstChild() { return this._first; } get lastChild() { return this._last; }
  get nextSibling() { return this._next; } get previousSibling() { return this._before; }
  get childNodes() { return this._kids ??= list(this._all()); }
  *_all() { for (let n = this._first; n; n = n._next) yield n; }
  get ownerDocument() { return this === document ? null : document; }
  get isConnected() { let n = this; while (n._parent || n._host) n = n._parent ?? n._host; return n === document; }
  getRootNode(o) { let n = this; while (n._parent || (o?.composed && n._host)) n = n._parent ?? n._host; return n; }
  get baseURI() { return document.baseURI; }
  get nodeValue() { return null; } set nodeValue(v) {}
  hasChildNodes() { return !!this._first; }
  contains(other) { for (let n = other; n; n = n._parent) if (n === this) return true; return false; }
  isSameNode(o) { return o === this; }
  isEqualNode(o) { return !!o && o.nodeType === this.nodeType && serialize(o) === serialize(this); }
  normalize() { for (const n of [...this._all()]) { if (n.nodeType === 3) { while (n._next?.nodeType === 3) { n.data += n._next.data; n._next.remove(); } if (!n.data) n.remove(); } else n.normalize(); } }
  compareDocumentPosition(other) {
    if (other === this) return 0;
    const path = n=>{ const p = []; for (; n; n = n._parent) p.unshift(n); return p; }, a = path(this), b = path(other);
    if (a[0] !== b[0]) return 35;
    let i = 0;
    while (a[i] === b[i] && i < a.length && i < b.length) i++;
    if (i === a.length) return 20;
    if (i === b.length) return 10;
    for (let n = a[i]; n; n = n._next) if (n === b[i]) return 4;
    return 2;
  }
  insertBefore(node,before) {
    if (!(node instanceof Node)) throw new TypeError('Expected a node');
    if (before === node) before = node._next;
    if (before && before._parent !== this) throw new DOMException('The reference node is not a child of this node.','NotFoundError');
    if (node.contains(this)) throw new DOMException('A node cannot contain itself.','HierarchyRequestError');
    const nodes = node.nodeType === 11 ? [...node._all()] : [node];
    for (const n of nodes) {
      if (n._parent) detach(n);
      n._parent = this;
      n._next = before ?? null;
      n._before = before ? before._before : this._last;
      if (n._before) n._before._next = n; else this._first = n;
      if (before) before._before = n; else this._last = n;
    }
    this._kids = undefined;
    if (nodes.length) {
      record(this,'childList',{addedNodes:list(nodes),nextSibling:before ?? null,previousSibling:nodes[0]._before});
      if (this.isConnected) for (const n of nodes) connect(n);
    }
    return node;
  }
  appendChild(node) { return this.insertBefore(node,null); }
  removeChild(node) {
    if (node?._parent !== this) throw new DOMException('The node to be removed is not a child of this node.','NotFoundError');
    detach(node);
    return node;
  }
  replaceChild(node,old) { const next = old._next === node ? node._next : old._next; this.removeChild(old); this.insertBefore(node,next); return old; }
  cloneNode(deep = false) {
    const copy = this._copy();
    if (deep) for (const n of this._all()) copy.appendChild(n.cloneNode(true));
    if (deep && this._content) for (const n of this._content._all()) copy.content.appendChild(n.cloneNode(true));
    return copy;
  }
  get textContent() { return text(this); }
  set textContent(v) { this.replaceChildren(...(v === null || v === '' || v === undefined ? [] : [String(v)])); }
  lookupNamespaceURI() { return HTML_NS; }
}
const KINDS = {ELEMENT_NODE:1,ATTRIBUTE_NODE:2,TEXT_NODE:3,CDATA_SECTION_NODE:4,PROCESSING_INSTRUCTION_NODE:7,COMMENT_NODE:8,DOCUMENT_NODE:9,DOCUMENT_TYPE_NODE:10,DOCUMENT_FRAGMENT_NODE:11,DOCUMENT_POSITION_DISCONNECTED:1,DOCUMENT_POSITION_PRECEDING:2,DOCUMENT_POSITION_FOLLOWING:4,DOCUMENT_POSITION_CONTAINS:8,DOCUMENT_POSITION_CONTAINED_BY:16};
Object.assign(Node,KINDS); Object.assign(Node.prototype,KINDS);
function detach(n) {
  const p = n._parent, was = custom.size && n.isConnected, detail = {removedNodes:list([n]),previousSibling:n._before,nextSibling:n._next};
  if (n._before) n._before._next = n._next; else p._first = n._next;
  if (n._next) n._next._before = n._before; else p._last = n._before;
  n._parent = n._next = n._before = null;
  p._kids = undefined;
  record(p,'childList',detail);
  if (was) each(n,e=>{ if (e._custom) react(e,'disconnectedCallback'); });
}
function text(node) {
  if (node.nodeType === 3) return node.data;
  let out = '';
  for (let n = node._first; n; n = n._next) if (n.nodeType !== 8) out += text(n);
  return out;
}
// Depth first over a subtree, including itself and shadow trees.
function each(root,visit) {
  visit(root);
  if (root._shadow) for (const n of [...root._shadow._all()]) each(n,visit);
  for (const n of [...root._all()]) each(n,visit);
}
// Old pages use an element's id as if it were a variable.
function global(id) {
  if (!/^[A-Za-z_$][\w$]*$/.test(id) || id in globalThis) return;
  Object.defineProperty(globalThis,id,{configurable:true,get:()=>document.getElementById(id) ?? undefined,set(v) { Object.defineProperty(globalThis,id,{value:v,writable:true,configurable:true,enumerable:true}); }});
}
const scripts = [];
function connect(root) {
  each(root,n=>{
    if (n.nodeType !== 1) return;
    if (n._attributes.id) global(n._attributes.id);
    if (n._custom) react(n,'connectedCallback'); else if (custom.has(n._tag)) upgrade(n);
    if (n._tag === 'script' && !n._ran && !n._inert && (n._attributes.src !== undefined || n._first)) { n._ran = true; scripts.push(n); }
    else if (n._tag === 'link' && /stylesheet|preload/.test(n._attributes.rel ?? '')) setTimeout(()=>fire(n,new Event('load')),30);
    else if (n._tag === 'iframe') setTimeout(()=>fire(n,new Event('load')),30);
  });
}

const parentMixin = {
  get children() { return this._elements ? list(this._elements()) : list([]); },
  get firstElementChild() { let n = this._first; while (n && n.nodeType !== 1) n = n._next; return n ?? null; },
  get lastElementChild() { let n = this._last; while (n && n.nodeType !== 1) n = n._before; return n ?? null; },
  get childElementCount() { return this.children.length; },
  *_elements() { for (let n = this._first; n; n = n._next) if (n.nodeType === 1) yield n; },
  append(...items) { for (const n of items) this.appendChild(n instanceof Node ? n : new Text(n)); },
  prepend(...items) { const first = this._first; for (const n of items) this.insertBefore(n instanceof Node ? n : new Text(n),first); },
  replaceChildren(...items) { while (this._first) detach(this._first); this.append(...items); },
  querySelector(s) { return search(this,s,true)[0] ?? null; },
  querySelectorAll(s) { return search(this,s); },
  getElementsByTagName(t) { const want = t.toLowerCase(), out = []; descend(this,n=>{ if (want === '*' || n._tag.toLowerCase() === want) out.push(n); }); return list(out); },
  getElementsByClassName(c) { const want = c.trim().split(/\s+/), out = []; descend(this,n=>{ const have = n.classes; if (have && want.every(w=>have.has(w))) out.push(n); }); return list(out); },
  getElementById(id) { let hit = null; descend(this,n=>{ if (n._attributes.id === String(id)) { hit = n; return true; } }); return hit; },
};
const childMixin = {
  remove() { if (this._parent) detach(this); },
  before(...items) { for (const n of items) this._parent?.insertBefore(n instanceof Node ? n : new Text(n),this); },
  after(...items) { const p = this._parent, next = this._next; for (const n of items) p?.insertBefore(n instanceof Node ? n : new Text(n),next); },
  replaceWith(...items) { const p = this._parent, next = this._next; if (!p) return; this.remove(); for (const n of items) p.insertBefore(n instanceof Node ? n : new Text(n),next?._parent === p ? next : null); },
  get nextElementSibling() { let n = this._next; while (n && n.nodeType !== 1) n = n._next; return n; },
  get previousElementSibling() { let n = this._before; while (n && n.nodeType !== 1) n = n._before; return n; },
};
const mix = (C,...parts)=>{ for (const part of parts) for (const [k,d] of Object.entries(Object.getOwnPropertyDescriptors(part))) Object.defineProperty(C.prototype,k,{...d,enumerable:false}); };
// Visit elements below a node in order. Return true to stop.
function descend(root,visit) {
  let n = root._first;
  while (n) {
    if (n.nodeType === 1 && visit(n)) return;
    if (n._first) { n = n._first; continue; }
    while (n && !n._next) { n = n._parent; if (n === root) return; }
    n = n?._next;
  }
}
const compiled = new Map();
function selectors(text) {
  let found = compiled.get(text);
  if (!found) {
    // :scope and :has are only common in scripts. :has is answered below.
    found = css.split(String(text),',').map(s=>{
      const has = /^(.*?):has\((.*)\)$/s.exec(s), c = css.compileSelector((has ? has[1] || '*' : s).replace(/:scope\b/g,'[-scope-]'));
      if (!c) throw new DOMException("'"+text+"' is not a valid selector.",'SyntaxError');
      return has ? {...c,has:has[2]} : c;
    });
    if (!found.length) throw new DOMException("'"+text+"' is not a valid selector.",'SyntaxError');
    if (compiled.size > 2000) compiled.clear();
    compiled.set(text,found);
  }
  return found;
}
const fits = (n,all)=>all.some(s=>(!s.parts[0].tag || n._tag === s.parts[0].tag) && (!s.parts[0].classes || n._attributes.class !== undefined) && css.matches(n,s) && (!s.has || n.querySelector(':scope '+s.has) !== null));
function search(root,text,one) {
  const simple = /^#([\w-]+)$/.exec(text);
  if (simple) { const hit = parentMixin.getElementById.call(root,simple[1]); return list(hit ? [hit] : []); }
  // Most lookups name one class or one tag. Skip the general matcher for those.
  const bare = /^(?:\.([\w-]+)|([a-zA-Z][\w-]*))$/.exec(text);
  if (bare) {
    const found = [], [,name,tag] = bare, low = tag?.toLowerCase();
    descend(root,name ? n=>{ const c = n._attributes.class; if (c !== undefined && (c === name || (c.includes(name) && n.classes.has(name)))) { found.push(n); return one; } } : n=>{ if (n._tag === low || n._tag === tag) { found.push(n); return one; } });
    return list(found);
  }
  const all = selectors(text), out = [], scope = String(text).includes(':scope') && root._attributes;
  if (scope) root._attributes['-scope-'] = '';
  try { descend(root,n=>{ if (fits(n,all)) { out.push(n); return one; } }); }
  finally { if (scope) delete root._attributes['-scope-']; }
  return list(out);
}

class CharacterData extends Node {
  constructor(data) { super(); this._data = String(data ?? ''); }
  get data() { return this._data; }
  set data(v) { const old = this._data; v = v === null ? '' : String(v); this._data = v; if (old !== v) record(this,'characterData',{oldValue:old}); }
  get nodeValue() { return this._data; } set nodeValue(v) { this.data = v; }
  get textContent() { return this._data; } set textContent(v) { this.data = v; }
  get length() { return this._data.length; }
  appendData(s) { this.data += s; } deleteData(i,n) { this.data = this._data.slice(0,i)+this._data.slice(i+n); } insertData(i,s) { this.data = this._data.slice(0,i)+s+this._data.slice(i); }
  replaceData(i,n,s) { this.data = this._data.slice(0,i)+s+this._data.slice(i+n); } substringData(i,n) { return this._data.slice(i,i+n); }
}
class Text extends CharacterData {
  get nodeType() { return 3; } get nodeName() { return '#text'; } get wholeText() { return this._data; }
  splitText(i) { const rest = new Text(this._data.slice(i)); this.data = this._data.slice(0,i); this._parent?.insertBefore(rest,this._next); return rest; }
  _copy() { return new Text(this._data); }
}
class Comment extends CharacterData { get nodeType() { return 8; } get nodeName() { return '#comment'; } _copy() { return new Comment(this._data); } }
class DocumentType extends Node { get nodeType() { return 10; } get nodeName() { return 'html'; } get name() { return 'html'; } get publicId() { return ''; } get systemId() { return ''; } _copy() { return new DocumentType(); } }
class DocumentFragment extends Node { get nodeType() { return 11; } get nodeName() { return '#document-fragment'; } _copy() { return new DocumentFragment(); } }
class ShadowRoot extends DocumentFragment {
  get host() { return this._host; } get mode() { return this._mode; }
  get innerHTML() { return inner(this); } set innerHTML(v) { fill(this,v); }
  get activeElement() { return null; } get adoptedStyleSheets() { return this._sheets ?? []; } set adoptedStyleSheets(v) { this._sheets = v; }
}

class DOMTokenList {
  constructor(el,name) { Object.defineProperties(this,{_el:{value:el},_name:{value:name}}); }
  get _list() { return [...new Set((this._el._attributes[this._name] ?? '').split(/\s+/).filter(Boolean))]; }
  _set(l) { this._el.setAttribute(this._name,l.join(' ')); }
  get length() { return this._list.length; } get value() { return this._el._attributes[this._name] ?? ''; } set value(v) { this._el.setAttribute(this._name,v); }
  contains(t) { return this._list.includes(String(t)); } item(i) { return this._list[i] ?? null; }
  add(...t) { const l = this._list, n = l.length; for (const x of t) if (x !== '' && !l.includes(String(x))) l.push(String(x)); if (l.length !== n) this._set(l); }
  remove(...t) { const l = this._list, k = l.filter(x=>!t.map(String).includes(x)); if (k.length !== l.length) this._set(k); }
  toggle(t,force) { const has = this.contains(t); if (force ?? !has) { this.add(t); return true; } this.remove(t); return false; }
  replace(a,b) { if (!this.contains(a)) return false; this._set(this._list.map(x=>x === a ? b : x)); return true; }
  supports() { return true; } forEach(f,t) { this._list.forEach(f,t); } toString() { return this.value; }
  [Symbol.iterator]() { return this._list[Symbol.iterator](); } keys() { return this._list.keys(); } values() { return this._list.values(); } entries() { return this._list.entries(); }
}
const dash = k=>k === 'cssFloat' ? 'float' : k.startsWith('--') ? k : k.replace(/[A-Z]/g,c=>'-'+c.toLowerCase()).replace(/^(webkit|moz|ms)-/,'-$1-');
class CSSStyleDeclaration {
  _read() { return Object.fromEntries(css.parseDeclarations(this._el?._attributes.style ?? '').map(([k,v,i])=>[k,v+(i ? ' !important' : '')])); }
  _write(o) { const s = Object.entries(o).map(([k,v])=>k+': '+v+';').join(' '); if (s) this._el.setAttribute('style',s); else if (this._el._attributes.style !== undefined) this._el.setAttribute('style',''); }
  getPropertyValue(k) { return (this._read()[dash(k)] ?? '').replace(/ !important$/,''); } getPropertyPriority(k) { return /!important$/.test(this._read()[dash(k)] ?? '') ? 'important' : ''; }
  setProperty(k,v,p) { const o = this._read(); if (v === '' || v === null || v === undefined) delete o[dash(k)]; else o[dash(k)] = String(v)+(p ? ' !important' : ''); this._write(o); }
  removeProperty(k) { const v = this.getPropertyValue(k); this.setProperty(k,''); return v; }
  get cssText() { return this._el?._attributes.style ?? ''; } set cssText(v) { this._el.setAttribute('style',v); }
  get length() { return Object.keys(this._read()).length; } item(i) { return Object.keys(this._read())[i] ?? ''; }
}
const styled = (el,base)=>new Proxy(Object.defineProperty(base ?? new CSSStyleDeclaration(),'_el',{value:el}),{
  get(t,k) { if (typeof k !== 'string' || k in t) { const v = Reflect.get(t,k,t); return typeof v === 'function' ? v.bind(t) : v; } return /^\d+$/.test(k) ? t.item(+k) : t.getPropertyValue(k); },
  set(t,k,v) { if (k === 'cssText') t.cssText = v; else t.setProperty(k,v); return true; }, has(t,k) { return typeof k === 'string'; },
});
class Attr { constructor(el,name) { this.ownerElement = el; this.name = this.nodeName = this.localName = name; this.specified = true; this.nodeType = 2; this.namespaceURI = null; } get value() { return this.ownerElement._attributes[this.name] ?? ''; } set value(v) { this.ownerElement.setAttribute(this.name,v); } }

class Element extends Node {
  constructor(tag = 'div',ns = HTML_NS) {
    super();
    this._tag = tag; this._ns = ns; this._attributes = Object.create(null);
  }
  get nodeType() { return 1; }
  get tagName() { return this._ns === HTML_NS ? this._tag.toUpperCase() : this._tag; } get nodeName() { return this.tagName; }
  get localName() { return this._tag; } get namespaceURI() { return this._ns; } get prefix() { return null; }
  // What css.js reads while matching.
  get tag() { return this._tag; } get attrs() { return this._attributes; } get parent() { return this._parent?.nodeType === 1 ? this._parent : null; }
  get prev() { return this.previousElementSibling; }
  get classes() { const c = this._attributes.class; if (c === undefined) return; if (this._classText !== c) { this._classText = c; this._classSet = new Set(c.split(/\s+/)); } return this._classSet; }
  get index() { let i = 1; for (let n = this.prev; n; n = n.prev) i++; return i; } get count() { return this._parent?.children?.length ?? 1; }
  get typeIndex() { let i = 1; for (let n = this.prev; n; n = n.prev) if (n._tag === this._tag) i++; return i; } get typeCount() { let i = 0; for (const n of this._parent?._elements?.() ?? []) if (n._tag === this._tag) i++; return i; }

  getAttribute(k) { return this._attributes[this._ns === HTML_NS ? String(k).toLowerCase() : k] ?? null; }
  hasAttribute(k) { return this.getAttribute(k) !== null; } getAttributeNames() { return Object.keys(this._attributes); } hasAttributes() { return this.getAttributeNames().length > 0; }
  setAttribute(k,v) {
    k = this._ns === HTML_NS ? String(k).toLowerCase() : String(k);
    if (!k || /[\s"'>\/=]/.test(k)) throw new DOMException("'"+k+"' is not a valid attribute name.",'InvalidCharacterError');
    const old = this._attributes[k] ?? null;
    v = String(v);
    this._attributes[k] = v;
    record(this,'attributes',{attributeName:k,oldValue:old});
    if (this._custom?.watch.includes(k)) react(this,'attributeChangedCallback',k,old,v,null);
  }
  removeAttribute(k) {
    k = this._ns === HTML_NS ? String(k).toLowerCase() : k;
    const old = this._attributes[k];
    if (old === undefined) return;
    delete this._attributes[k];
    record(this,'attributes',{attributeName:k,oldValue:old});
    if (this._custom?.watch.includes(k)) react(this,'attributeChangedCallback',k,old,null,null);
  }
  toggleAttribute(k,force) { const has = this.hasAttribute(k); if (force ?? !has) { if (!has) this.setAttribute(k,''); return true; } this.removeAttribute(k); return false; }
  getAttributeNS(_,k) { return this.getAttribute(k); } setAttributeNS(_,k,v) { this.setAttribute(k,v); } removeAttributeNS(_,k) { this.removeAttribute(k); } hasAttributeNS(_,k) { return this.hasAttribute(k); }
  getAttributeNode(k) { return this.hasAttribute(k) ? new Attr(this,k.toLowerCase()) : null; } setAttributeNode(a) { this.setAttribute(a.name,a.value); } removeAttributeNode(a) { this.removeAttribute(a.name); return a; }
  get attributes() { const l = this.getAttributeNames().map(k=>new Attr(this,k)); l.getNamedItem = k=>l.find(a=>a.name === k) ?? null; l.item = i=>l[i] ?? null; for (const a of l) if (!(a.name in l)) l[a.name] = a; return l; }
  get id() { return this._attributes.id ?? ''; } set id(v) { this.setAttribute('id',v); }
  get className() { return this._attributes.class ?? ''; } set className(v) { this.setAttribute('class',v); }
  get classList() { return this._classList ??= new DOMTokenList(this,'class'); } set classList(v) { this.className = v; }
  get slot() { return this._attributes.slot ?? ''; } set slot(v) { this.setAttribute('slot',v); }
  matches(s) { return fits(this,selectors(s)); } webkitMatchesSelector(s) { return this.matches(s); } msMatchesSelector(s) { return this.matches(s); }
  closest(s) { const all = selectors(s); for (let n = this; n?.nodeType === 1; n = n._parent) if (fits(n,all)) return n; return null; }
  get innerHTML() { return inner(this._content ?? this); } set innerHTML(v) { fill(this._tag === 'template' && this.content ? this.content : this,v,this._tag); }
  setHTMLUnsafe(v) { this.innerHTML = v; } getHTML() { return this.innerHTML; }
  get outerHTML() { return serialize(this); } set outerHTML(v) { this.replaceWith(...parse(v)); }
  insertAdjacentHTML(where,v) { this._adjacent(where,parse(v)); } insertAdjacentElement(where,n) { this._adjacent(where,[n]); return n; } insertAdjacentText(where,t) { this._adjacent(where,[new Text(t)]); }
  _adjacent(where,nodes) { ({beforebegin:()=>this.before(...nodes),afterbegin:()=>this.prepend(...nodes),beforeend:()=>this.append(...nodes),afterend:()=>this.after(...nodes)})[where.toLowerCase()](); }
  attachShadow(o = {}) { const s = this._shadow = new ShadowRoot(); s._host = this; s._mode = o.mode ?? 'open'; touch(); return s; }
  get shadowRoot() { return this._shadow?._mode === 'open' ? this._shadow : null; }
  // There are no pixels here. A box the size of a line keeps "is it visible" checks honest.
  getBoundingClientRect() { const on = this.isConnected && !concealed(this), w = on ? viewport.width : 0, h = on ? 16 : 0; return {x:0,y:0,left:0,top:0,right:w,bottom:h,width:w,height:h,toJSON() { return {x:0,y:0,width:w,height:h}; }}; }
  getClientRects() { const r = this.getBoundingClientRect(); return r.width ? [r] : []; }
  get clientWidth() { return this.getBoundingClientRect().width; } get clientHeight() { return this === document.documentElement ? viewport.height : this.getBoundingClientRect().height; } get clientLeft() { return 0; } get clientTop() { return 0; }
  get scrollWidth() { return this.clientWidth; } get scrollHeight() { return this.clientHeight; } get scrollTop() { return this._top ?? 0; } set scrollTop(v) { this._top = v; } get scrollLeft() { return 0; } set scrollLeft(v) {}
  scrollIntoView() { if (this.isConnected) call('scroll',this._id); } scrollTo() {} scroll() {} scrollBy() {} animate() { return {finished:Promise.resolve(),cancel() {},finish() {},play() {},pause() {},addEventListener() {},removeEventListener() {},onfinish:null}; } getAnimations() { return []; }
  setPointerCapture() {} releasePointerCapture() {} hasPointerCapture() { return false; } requestFullscreen() { return Promise.reject(new TypeError('Not supported')); } checkVisibility() { return !concealed(this); }
  _copy() { const n = create(this._tag,this._ns); Object.assign(n._attributes,this._attributes); if (this._value !== undefined) n._value = this._value; if (this._checked !== undefined) n._checked = this._checked; return n; }
}
mix(Element,parentMixin,childMixin); mix(CharacterData,childMixin); mix(DocumentType,childMixin); mix(DocumentFragment,parentMixin);
handlers(Element.prototype,TYPES);
const concealed = el=>{ for (let n = el; n?.nodeType === 1; n = n._parent) if (n._attributes.hidden !== undefined || /display\s*:\s*none/.test(n._attributes.style ?? '') || (shows.length && !/display/.test(n._attributes.style ?? '') && shown(n,'display') === 'none')) return true; return false; };

const RAW = new Set(['script','style','xmp','iframe','noembed','noframes','plaintext']), VOID = new Set(['area','base','br','col','embed','hr','img','input','link','meta','param','source','track','wbr']);
const escape = (s,q)=>s.replace(q ? /[&\u00a0"]/g : /[&\u00a0<>]/g,c=>({'&':'&amp;','\u00a0':'&nbsp;','"':'&quot;','<':'&lt;','>':'&gt;'})[c]);
function serialize(n) {
  switch (n.nodeType) {
    case 3: return RAW.has(n._parent?._tag) ? n.data : escape(n.data);
    case 8: return '<!--'+n.data+'-->';
    case 10: return '<!DOCTYPE html>';
    case 1: { let s = '<'+n._tag; for (const k in n._attributes) s += ' '+k+'="'+escape(n._attributes[k],true)+'"'; return s+'>'+(VOID.has(n._tag) ? '' : inner(n._content ?? n)+'</'+n._tag+'>'); }
    default: return inner(n);
  }
}
const inner = n=>{ let s = ''; for (const c of n._all()) s += serialize(c); return s; };
// From parser output to live nodes.
function adopt(n,ns = HTML_NS,inert = false) {
  if (n.text !== undefined) return new Text(n.text);
  if (n.comment !== undefined) return new Comment(n.comment);
  if (n.tag === 'svg') ns = SVG_NS; else if (n.tag === 'math') ns = MATH_NS;
  const el = create(n.tag,ns,true);
  for (const k in n.attrs) el._attributes[k] = n.attrs[k];
  if (inert && n.tag === 'script') el._inert = true;
  if (n.id !== undefined) el._id = n.id;
  const into = n.tag === 'template' ? el.content : el, below = n.tag === 'foreignobject' ? HTML_NS : ns;
  for (const c of n.children) link(into,adopt(c,below,inert || n.tag === 'template' && false));
  if (custom.has(n.tag)) el._late = true;
  return el;
}
function link(parent,n) { n._parent = parent; n._before = parent._last; if (parent._last) parent._last._next = n; else parent._first = n; parent._last = n; parent._kids = undefined; }
const parse = (v,inert = true)=>html.parseHTML(String(v),{comments:true,fragment:true}).body.children.map(n=>adopt(n,HTML_NS,inert));
function fill(node,v,tag) {
  while (node._first) detach(node._first);
  v = v === null ? '' : String(v);
  if (RAW.has(tag) || tag === 'textarea') { if (v) node.appendChild(new Text(v)); return; }
  const f = new DocumentFragment();
  for (const n of parse(v)) link(f,n);
  if (f._first) node.insertBefore(f,null);
}

// ---- custom elements ------------------------------------------------------------

const custom = new Map(), building = [], waiting = new Map();
function react(el,name,...args) { try { el[name]?.(...args); } catch (error) { report(error); } }
function upgrade(el) {
  const d = custom.get(el._tag);
  if (!d || el._custom) return;
  el._custom = d;
  building.push(el);
  try { new d.C(); } catch (error) { report(error); }
  if (building.at(-1) === el) building.pop();
  for (const k of d.watch) if (el._attributes[k] !== undefined) react(el,'attributeChangedCallback',k,null,el._attributes[k],null);
  if (el.isConnected) react(el,'connectedCallback');
}
const customElements = {
  define(name,C) {
    if (custom.has(name)) throw new DOMException("'"+name+"' has already been defined.",'NotSupportedError');
    custom.set(name,{C,name,watch:[...(C.observedAttributes ?? [])]});
    each(document,n=>{ if (n._tag === name) upgrade(n); });
    waiting.get(name)?.resolve(C);
  },
  get:name=>custom.get(name)?.C, getName:C=>[...custom.values()].find(d=>d.C === C)?.name ?? null, upgrade(root) { each(root,n=>{ if (n._tag) upgrade(n); }); },
  whenDefined(name) { if (custom.has(name)) return Promise.resolve(custom.get(name).C); if (!waiting.has(name)) waiting.set(name,Promise.withResolvers()); return waiting.get(name).promise; },
};
class HTMLElement extends Element {
  constructor(tag,ns) {
    if (!Object.hasOwn(new.target,'_known')) {
      const el = building.pop();
      if (el) { super(el._tag); Object.setPrototypeOf(el,new.target.prototype); return el; }
      const d = [...custom.values()].find(d=>d.C === new.target);
      if (!d) throw new TypeError('Illegal constructor');
      super(d.name);
      this._custom = d;
      return;
    }
    super(tag,ns);
  }
  get style() { return this._style ??= styled(this); } set style(v) { this.setAttribute('style',v); }
  get dataset() {
    const el = this, name = k=>'data-'+k.replace(/[A-Z]/g,c=>'-'+c.toLowerCase());
    return this._data ??= new Proxy({},{get:(_,k)=>typeof k === 'string' ? el._attributes[name(k)] : undefined,set(_,k,v) { el.setAttribute(name(k),v); return true; },deleteProperty(_,k) { el.removeAttribute(name(k)); return true; },has:(_,k)=>typeof k === 'string' && name(k) in el._attributes,
      ownKeys:()=>Object.keys(el._attributes).filter(k=>k.startsWith('data-')).map(k=>k.slice(5).replace(/-([a-z])/g,(_,c)=>c.toUpperCase())),getOwnPropertyDescriptor:(_,k)=>name(k) in el._attributes ? {value:el._attributes[name(k)],enumerable:true,configurable:true,writable:true} : undefined});
  }
  get innerText() { return text(this).replace(/[ \t\n]+/g,' ').trim(); } set innerText(v) { this.textContent = v; } get outerText() { return this.innerText; }
  get hidden() { return this.hasAttribute('hidden'); } set hidden(v) { this.toggleAttribute('hidden',!!v); }
  get tabIndex() { return parseInt(this._attributes.tabindex ?? (/^(a|button|input|select|textarea)$/.test(this._tag) ? 0 : -1)); } set tabIndex(v) { this.setAttribute('tabindex',v); }
  get isContentEditable() { return false; } get offsetParent() { return this.isConnected && !concealed(this) ? document.body : null; } get offsetWidth() { return this.clientWidth; } get offsetHeight() { return this.getBoundingClientRect().height; } get offsetTop() { return 0; } get offsetLeft() { return 0; }
  click() { press(this); }
  focus() { if (document._active === this || !this.isConnected) return; const old = document._active; document._active = this; touch(); if (old) { fire(old,new FocusEvent('blur')); fire(old,new FocusEvent('focusout',{bubbles:true})); } fire(this,new FocusEvent('focus')); fire(this,new FocusEvent('focusin',{bubbles:true})); }
  blur() { if (document._active !== this) return; document._active = null; touch(); fire(this,new FocusEvent('blur')); fire(this,new FocusEvent('focusout',{bubbles:true})); }
  showPopover() { this.setAttribute('open',''); } hidePopover() { this.removeAttribute('open'); } togglePopover() { this.toggleAttribute('open'); } attachInternals() { return {setFormValue() {},setValidity() {},states:new Set(),form:null}; }
}
HTMLElement._known = true;
class SVGElement extends HTMLElement { get className() { return {baseVal:this._attributes.class ?? '',animVal:this._attributes.class ?? ''}; } set className(v) { this.setAttribute('class',v); } get ownerSVGElement() { return this.closest('svg'); } getBBox() { return {x:0,y:0,width:0,height:0}; } getTotalLength() { return 0; } }
SVGElement._known = true;

const tags = {}, classes = {EventTarget,Node,Element,HTMLElement,SVGElement,SVGSVGElement:SVGElement,CharacterData,Text,Comment,DocumentType,DocumentFragment,ShadowRoot,NodeList,HTMLCollection:NodeList,NamedNodeMap:Array,DOMTokenList,CSSStyleDeclaration,Attr,MutationObserver,Event,CustomEvent,UIEvent,MouseEvent,PointerEvent,KeyboardEvent,InputEvent,FocusEvent,SubmitEvent,...extra,DOMException};
const define = (name,list,body = {},strings = '',flags = '')=>{
  const C = {[name]:class extends HTMLElement {}}[name];
  C._known = true;
  for (const pair of strings.split(' ').filter(Boolean)) { const [prop,attr = prop.toLowerCase()] = pair.split(':'); Object.defineProperty(C.prototype,prop,{configurable:true,enumerable:true,get() { return this._attributes[attr] ?? ''; },set(v) { this.setAttribute(attr,v); }}); }
  for (const pair of flags.split(' ').filter(Boolean)) { const [prop,attr = prop.toLowerCase()] = pair.split(':'); Object.defineProperty(C.prototype,prop,{configurable:true,enumerable:true,get() { return this._attributes[attr] !== undefined; },set(v) { this.toggleAttribute(attr,!!v); }}); }
  mix(C,body);
  for (const t of list.split(' ')) tags[t] = C;
  return classes[name] = C;
};
const absolute = attr=>({get() { const v = this._attributes[attr]; if (v === undefined) return ''; try { return new URL(v,document.baseURI).href; } catch { return v; } },set(v) { this.setAttribute(attr,v); },configurable:true,enumerable:true});
const formOf = n=>{ const id = n._attributes.form; return (id ? document.getElementById(id) : n.closest('form')) ?? null; };
const checks = {willValidate:true,validationMessage:'',checkValidity() { const ok = this._attributes.required === undefined || (this.type === 'checkbox' ? this.checked : !!this.value); if (!ok) fire(this,new Event('invalid',{cancelable:true})); return ok; },reportValidity() { return this.checkValidity(); },setCustomValidity() {},get validity() { const missing = this._attributes.required !== undefined && !this.value; return {valid:!missing,valueMissing:missing}; },get form() { return formOf(this); },get labels() { const id = this.id; return list(id ? document.querySelectorAll('label[for="'+id+'"]') : []); }};
define('HTMLAnchorElement','a area',{get text() { return text(this); },set text(v) { this.textContent = v; },toString() { return this.href; }},'target rel download type hreflang');
Object.defineProperty(classes.HTMLAnchorElement.prototype,'href',absolute('href'));
for (const k of ['protocol','host','hostname','port','pathname','search','hash','origin']) Object.defineProperty(classes.HTMLAnchorElement.prototype,k,{configurable:true,get() { try { return new URL(this.href)[k]; } catch { return ''; } },set(v) { const u = new URL(this.href); u[k] = v; this.href = u.href; }});
define('HTMLImageElement','img',{get complete() { return !this._loading; },get naturalWidth() { if (this._bitmap) return this._bitmap.width; return parseInt(this._attributes.width) || 100; },get naturalHeight() { if (this._bitmap) return this._bitmap.height; return parseInt(this._attributes.height) || 100; },get width() { return parseInt(this._attributes.width) || this.naturalWidth; },set width(v) { this.setAttribute('width',v); },get height() { return parseInt(this._attributes.height) || this.naturalHeight; },set height(v) { this.setAttribute('height',v); },decode() { return Promise.resolve(); },
  get src() { return absolute('src').get.call(this); },set src(v) { this.setAttribute('src',v); this._bitmap = undefined; this._loading = true; setTimeout(()=>{ if (!this._loading) return; if (!this.isConnected || canvasUsed) load(this); else { this._loading = false; fire(this,new Event('load')); } },0); }},'alt srcset sizes loading decoding crossOrigin currentSrc:src');
define('HTMLInputElement','input',{...{},
  get value() { return ['checkbox','radio'].includes(this.type) ? this._attributes.value ?? 'on' : this._value ?? this._attributes.value ?? ''; },
  set value(v) { v = v === null || v === undefined ? '' : String(v); if (['checkbox','radio','submit','button','hidden','reset'].includes(this.type)) this.setAttribute('value',v); else { this._value = v; touch(); } },
  get defaultValue() { return this._attributes.value ?? ''; },set defaultValue(v) { this.setAttribute('value',v); },
  get checked() { return this._checked ?? this._attributes.checked !== undefined; },
  set checked(v) { this._checked = !!v; if (v && this.type === 'radio' && this.name) for (const n of (this.form ?? document).querySelectorAll('input[type=radio]')) if (n !== this && n.name === this.name) n._checked = false; touch(); },
  get defaultChecked() { return this._attributes.checked !== undefined; },set defaultChecked(v) { this.toggleAttribute('checked',!!v); },
  get type() { return (this._attributes.type ?? 'text').toLowerCase(); },set type(v) { this.setAttribute('type',v); },
  get valueAsNumber() { return parseFloat(this.value); },set valueAsNumber(v) { this.value = v; },get files() { return list([]); },indeterminate:false,
  selectionStart:0,selectionEnd:0,select() {},setSelectionRange() {},setRangeText() {},stepUp() { this.value = (+this.value || 0)+(+this.step || 1); },stepDown() { this.value = (+this.value || 0)-(+this.step || 1); },showPicker() {}},
  'name placeholder min max step pattern autocomplete src alt formAction inputMode accept','disabled required readOnly multiple autofocus');
define('HTMLTextAreaElement','textarea',{get value() { return this._value ?? text(this); },set value(v) { this._value = v === null ? '' : String(v); touch(); },get defaultValue() { return text(this); },set defaultValue(v) { this.textContent = v; },get type() { return 'textarea'; },get textLength() { return this.value.length; },selectionStart:0,selectionEnd:0,select() {},setSelectionRange() {}},'name placeholder rows cols wrap','disabled required readOnly autofocus');
define('HTMLButtonElement','button',{get type() { return (this._attributes.type ?? 'submit').toLowerCase(); },set type(v) { this.setAttribute('type',v); }},'name value formAction formMethod','disabled autofocus');
define('HTMLOptionElement','option',{get value() { return this._attributes.value ?? this.text; },set value(v) { this.setAttribute('value',v); },get text() { return text(this).replace(/\s+/g,' ').trim(); },set text(v) { this.textContent = v; },get label() { return this._attributes.label ?? this.text; },get index() { return this.closest('select')?.options.indexOf(this) ?? 0; },
  get selected() { return this._selected ?? this._attributes.selected !== undefined; },set selected(v) { const s = this.closest('select'); if (v && s && !s.multiple) for (const o of s.options) o._selected = false; this._selected = !!v; touch(); }},'','disabled defaultSelected:selected');
define('HTMLSelectElement','select',{get options() { const l = this.querySelectorAll('option'); l.selectedIndex = this._at(l); return l; },_at(l) { const i = l.findLastIndex(o=>o.selected); return i < 0 && !this.multiple && l.length ? 0 : i; },get selectedIndex() { return this._at(this.querySelectorAll('option')); },set selectedIndex(i) { const l = this.querySelectorAll('option'); l.forEach((o,n)=>{ o._selected = n === i; }); touch(); },get selectedOptions() { const l = this.querySelectorAll('option'), i = this._at(l); return list(this.multiple ? l.filter(o=>o.selected) : i < 0 ? [] : [l[i]]); },
  get value() { return this.selectedOptions[0]?.value ?? ''; },set value(v) { const l = this.querySelectorAll('option'); this.selectedIndex = l.findIndex(o=>o.value === String(v)); },get type() { return this.multiple ? 'select-multiple' : 'select-one'; },get length() { return this.options.length; },add(o,before) { this.insertBefore(o,typeof before === 'number' ? this.options[before] : before ?? null); },item(i) { return this.options[i] ?? null; }},'name','disabled required multiple');
define('HTMLFormElement','form',{get elements() { return this.querySelectorAll('input,select,textarea,button,fieldset'); },get length() { return this.elements.length; },get action() { return this._attributes.action === undefined ? location.href : absolute('action').get.call(this); },set action(v) { this.setAttribute('action',v); },get method() { return (this._attributes.method ?? 'get').toLowerCase(); },set method(v) { this.setAttribute('method',v); },
  submit() { call('submit',{form:this._id}); },requestSubmit(by) { if (fire(this,new SubmitEvent('submit',{bubbles:true,cancelable:true,submitter:by ?? null}))) call('submit',{form:this._id,by:by?._id}); },
  reset() { if (!fire(this,new Event('reset',{bubbles:true,cancelable:true}))) return; for (const n of this.elements) { n._value = n._checked = undefined; for (const o of n.options ?? []) o._selected = undefined; } touch(); },checkValidity() { return [...this.elements].every(n=>!n.checkValidity || n.checkValidity()); },reportValidity() { return this.checkValidity(); }},'name target enctype acceptCharset:accept-charset','noValidate');
for (const n of ['HTMLInputElement','HTMLTextAreaElement','HTMLButtonElement','HTMLSelectElement']) mix(classes[n],checks);
define('HTMLScriptElement','script',{get src() { return absolute('src').get.call(this); },set src(v) { this.setAttribute('src',v); if (this.isConnected && !this._ran) connect(this); },get text() { return text(this); },set text(v) { this.textContent = v; }},'type charset crossOrigin nonce integrity','defer noModule');
Object.defineProperty(classes.HTMLScriptElement.prototype,'async',{get() { return this._async ?? true; },set(v) { this._async = !!v; }});
classes.HTMLScriptElement.supports = t=>['classic','module','importmap'].includes(t);
define('HTMLLinkElement','link',{relList:{supports:()=>false},sheet:null},'rel type media as crossOrigin','disabled'); Object.defineProperty(classes.HTMLLinkElement.prototype,'href',absolute('href'));
// Rules that scripts insert one at a time are written back as text for the cascade.
class CSSStyleSheet { constructor() { this.cssRules = []; this.disabled = false; } get rules() { return this.cssRules; } insertRule(r,i = 0) { this.cssRules.splice(i,0,{cssText:r,selectorText:r.split('{')[0].trim(),style:{}}); this._sync(); return i; } deleteRule(i) { this.cssRules.splice(i,1); this._sync(); } addRule(s,r) { this.insertRule(s+'{'+r+'}',this.cssRules.length); return -1; } replaceSync(t) { this.cssRules = [{cssText:t}]; this._sync(); } replace(t) { this.replaceSync(t); return Promise.resolve(this); } _sync() { if (this.ownerNode) { this.ownerNode._sheetText = this.cssRules.map(r=>r.cssText).join('\n'); } touch(); } }
define('HTMLStyleElement','style',{get sheet() { if (!this._sheet) { this._sheet = new CSSStyleSheet(); this._sheet.ownerNode = this; } return this._sheet; },styleSheet:undefined},'type media nonce','disabled');
define('HTMLTemplateElement','template',{get content() { return this._content ??= new DocumentFragment(); }});
define('HTMLIFrameElement','iframe',{contentWindow:null,contentDocument:null},'name width height allow sandbox srcdoc'); Object.defineProperty(classes.HTMLIFrameElement.prototype,'src',absolute('src'));
define('HTMLMediaElement','audio',{play() { return Promise.reject(new DOMException('Media does not play in a terminal.','NotSupportedError')); },pause() {},load() {},canPlayType() { return ''; },paused:true,currentTime:0,duration:NaN,volume:1,muted:false},'preload','autoplay loop controls'); Object.defineProperty(classes.HTMLMediaElement.prototype,'src',absolute('src'));
define('HTMLVideoElement','video',Object.getOwnPropertyDescriptors({}),'poster width height'); mix(classes.HTMLVideoElement,{play:classes.HTMLMediaElement.prototype.play,pause() {},load() {},canPlayType() { return ''; },paused:true}); Object.defineProperty(classes.HTMLVideoElement.prototype,'src',absolute('src')); classes.HTMLAudioElement = classes.HTMLMediaElement;

// ---- canvas ---------------------------------------------------------------------
// The context keeps the state a script can read back and lists what to draw. The
// list leaves in one piece at the end of a turn and is drawn outside.
let drawing = [], canvasUsed = false;
const draw = (...op)=>{ if (!drawing.length) call('drew'); drawing.push(op); if (drawing.length > 20000) flushDrawing(); };
const flushDrawing = ()=>{ if (drawing.length) { const d = drawing; drawing = []; call('draw',d); } };
const mul = (m,n)=>[m[0]*n[0]+m[2]*n[1],m[1]*n[0]+m[3]*n[1],m[0]*n[2]+m[2]*n[3],m[1]*n[2]+m[3]*n[3],m[0]*n[4]+m[2]*n[5]+m[4],m[1]*n[4]+m[3]*n[5]+m[5]];
class DOMMatrix {
  constructor(v = [1,0,0,1,0,0]) { if (typeof v === 'string') { const f = v.match(/-?[\d.]+(?:e-?\d+)?/g); v = f?.length === 6 ? f.map(Number) : [1,0,0,1,0,0]; } this._m = v.length === 16 ? [v[0],v[1],v[4],v[5],v[12],v[13]] : [...v]; }
  multiply(o) { return new DOMMatrix(mul(this._m,o._m)); } translate(x = 0,y = 0) { return new DOMMatrix(mul(this._m,[1,0,0,1,x,y])); } scale(x = 1,y = x) { return new DOMMatrix(mul(this._m,[x,0,0,y,0,0])); } rotate(d = 0) { const r = d*Math.PI/180, c = Math.cos(r), s = Math.sin(r); return new DOMMatrix(mul(this._m,[c,s,-s,c,0,0])); }
  inverse() { const [a,b,c,d,e,f] = this._m, q = a*d-b*c; return new DOMMatrix([d/q,-b/q,-c/q,a/q,(c*f-d*e)/q,(b*e-a*f)/q]); } transformPoint(p) { const m = this._m, x = p.x ?? 0, y = p.y ?? 0; return {x:m[0]*x+m[2]*y+m[4],y:m[1]*x+m[3]*y+m[5],z:0,w:1}; } get is2D() { return true; } get isIdentity() { return this._m.join() === '1,0,0,1,0,0'; } toString() { return 'matrix('+this._m.join(', ')+')'; }
}
['a','b','c','d','e','f'].forEach((k,i)=>Object.defineProperty(DOMMatrix.prototype,k,{get() { return this._m[i]; },set(v) { this._m[i] = v; }})); [['m11',0],['m12',1],['m21',2],['m22',3],['m41',4],['m42',5]].forEach(([k,i])=>Object.defineProperty(DOMMatrix.prototype,k,{get() { return this._m[i]; },set(v) { this._m[i] = v; }}));
const num = v=>+v;
const pathMixin = {
  moveTo(x,y) { this._add('m',num(x),num(y)); }, lineTo(x,y) { this._add('l',num(x),num(y)); }, closePath() { this._add('z'); }, rect(x,y,w,h) { this._add('r',num(x),num(y),num(w),num(h)); },
  quadraticCurveTo(a,b,x,y) { this._add('q',num(a),num(b),num(x),num(y)); }, bezierCurveTo(a,b,c,d,x,y) { this._add('c',num(a),num(b),num(c),num(d),num(x),num(y)); },
  arc(x,y,r,a,b,back = false) { if (r < 0) throw new DOMException('The radius is negative.','IndexSizeError'); this._add('a',num(x),num(y),num(r),num(r),0,num(a),num(b),back ? 1 : 0); }, ellipse(x,y,rx,ry,turn,a,b,back = false) { this._add('a',num(x),num(y),num(rx),num(ry),num(turn),num(a),num(b),back ? 1 : 0); }, arcTo(a,b,c,d,r) { this._add('t',num(a),num(b),num(c),num(d),num(r)); },
  roundRect(x,y,w,h,r = 0) { const q = (Array.isArray(r) ? r : [r]).map(v=>typeof v === 'object' ? v.x : +v), c = [q[0],q[1] ?? q[0],q[2] ?? q[0],q[3] ?? q[1] ?? q[0]].map(v=>Math.min(v,Math.abs(w)/2,Math.abs(h)/2)); this.moveTo(x+c[0],y); this.lineTo(x+w-c[1],y); this.arcTo(x+w,y,x+w,y+c[1],c[1]); this.lineTo(x+w,y+h-c[2]); this.arcTo(x+w,y+h,x+w-c[2],y+h,c[2]); this.lineTo(x+c[3],y+h); this.arcTo(x,y+h,x,y+h-c[3],c[3]); this.lineTo(x,y+c[0]); this.arcTo(x,y,x+c[0],y,c[0]); this.closePath(); },
};
class Path2D {
  constructor(from) { this._p = from instanceof Path2D ? [...from._p] : []; if (typeof from === 'string') this._svg(from); }
  _add(...c) { this._p.push(c); } addPath(p,m) { if (m) this._p.push(['M',...(m._m ?? [m.a ?? 1,m.b ?? 0,m.c ?? 0,m.d ?? 1,m.e ?? 0,m.f ?? 0])],...p._p,['M',1,0,0,1,0,0]); else this._p.push(...p._p); }
  _svg(d) {
    let x = 0, y = 0, sx = 0, sy = 0, px = 0, py = 0, last = '';
    for (const [,op,rest] of d.matchAll(/([a-zA-Z])([^a-zA-Z]*(?:e-?\d[^a-zA-Z]*)*)/g)) {
      const v = (rest.match(/-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi) ?? []).map(Number), low = op.toLowerCase(), rel = op === low, n = {m:2,l:2,h:1,v:1,c:6,s:4,q:4,t:2,a:7,z:0}[low];
      if (n === undefined) continue;
      if (low === 'z') { this.closePath(); x = sx; y = sy; last = 'z'; continue; }
      for (let i = 0; i+n <= v.length; i += n) {
        const a = v.slice(i,i+n), ox = rel ? x : 0, oy = rel ? y : 0;
        if (low === 'm') { x = ox+a[0]; y = oy+a[1]; if (i) this.lineTo(x,y); else { this.moveTo(x,y); sx = x; sy = y; } }
        else if (low === 'l') { x = ox+a[0]; y = oy+a[1]; this.lineTo(x,y); } else if (low === 'h') { x = ox+a[0]; this.lineTo(x,y); } else if (low === 'v') { y = oy+a[0]; this.lineTo(x,y); }
        else if (low === 'c' || low === 's') { const c = low === 'c' ? a : [...('cs'.includes(last) ? [2*x-px-ox,2*y-py-oy] : [x-ox,y-oy]),...a]; this.bezierCurveTo(ox+c[0],oy+c[1],ox+c[2],oy+c[3],ox+c[4],oy+c[5]); px = ox+c[2]; py = oy+c[3]; x = ox+c[4]; y = oy+c[5]; }
        else if (low === 'q' || low === 't') { const c = low === 'q' ? a : [...('qt'.includes(last) ? [2*x-px-ox,2*y-py-oy] : [x-ox,y-oy]),...a]; this.quadraticCurveTo(ox+c[0],oy+c[1],ox+c[2],oy+c[3]); px = ox+c[0]; py = oy+c[1]; x = ox+c[2]; y = oy+c[3]; }
        else if (low === 'a') {
          let [rx,ry,deg,large,sweep,ex,ey] = a; ex += ox; ey += oy; rx = Math.abs(rx); ry = Math.abs(ry);
          if (!rx || !ry) this.lineTo(ex,ey);
          else { const t = deg*Math.PI/180, c = Math.cos(t), s = Math.sin(t), dx = (x-ex)/2, dy = (y-ey)/2, u = c*dx+s*dy, w = c*dy-s*dx, big = u*u/rx/rx+w*w/ry/ry; if (big > 1) { rx *= Math.sqrt(big); ry *= Math.sqrt(big); } const k = (large === sweep ? -1 : 1)*Math.sqrt(Math.max(0,(rx*rx*ry*ry-rx*rx*w*w-ry*ry*u*u)/(rx*rx*w*w+ry*ry*u*u))), cu = k*rx*w/ry, cw = -k*ry*u/rx; this.ellipse(c*cu-s*cw+(x+ex)/2,s*cu+c*cw+(y+ey)/2,rx,ry,t,Math.atan2((w-cw)/ry,(u-cu)/rx),Math.atan2((-w-cw)/ry,(-u-cu)/rx),!sweep); }
          x = ex; y = ey;
        }
        last = low;
      }
    }
  }
}
mix(Path2D,pathMixin);
class ImageData { constructor(a,b,c) { if (typeof a === 'number') { this.width = a|0; this.height = b|0; this.data = new Uint8ClampedArray(this.width*this.height*4); } else { this.data = a; this.width = b; this.height = c ?? a.length/4/b; } this.colorSpace = 'srgb'; } }
class CanvasGradient { constructor(kind,v) { this._id = -(++ticket); this._k = kind; this._v = v; this._s = []; } addColorStop(o,c) { if (!(o >= 0 && o <= 1)) throw new DOMException('The offset is outside 0 to 1.','IndexSizeError'); this._s.push([+o,String(c)]); this._sent = false; } _use() { if (!this._sent) { draw(this._id,'paint',this._k,this._v,this._s); this._sent = true; } return this._id; } }
class CanvasPattern { constructor(from,repeat) { this._id = -(++ticket); this._f = from; this._r = repeat || 'repeat'; } setTransform(m) { this._m = m?._m; this._sent = false; } _use() { if (!this._sent) { draw(this._id,'paint','pattern',this._f,this._r,this._m); this._sent = true; } return this._id; } }
const pictureOf = v=>{
  if (v instanceof classes.HTMLCanvasElement || v instanceof OffscreenCanvas) return {canvas:v._id};
  if (v instanceof ImageBitmap) return v._from;
  if (v instanceof classes.HTMLImageElement) { if (!v._bitmap && !v._loading && v.src) load(v); return v._bitmap ? {url:v._bitmap.url} : undefined; }
  if (v instanceof classes.HTMLVideoElement) return;
  throw new TypeError('That cannot be drawn on a canvas');
};
const STATE = {fillStyle:['fill','#000000'],strokeStyle:['stroke','#000000'],lineWidth:['width',1],lineCap:['cap','butt'],lineJoin:['join','miter'],miterLimit:['miter',10],lineDashOffset:['dashAt',0],globalAlpha:['alpha',1],globalCompositeOperation:['mode','source-over'],font:['font','10px sans-serif'],textAlign:['align','start'],textBaseline:['base','alphabetic'],imageSmoothingEnabled:['smooth',true],
  shadowBlur:[null,0],shadowColor:[null,'rgba(0, 0, 0, 0)'],shadowOffsetX:[null,0],shadowOffsetY:[null,0],filter:[null,'none'],imageSmoothingQuality:[null,'low'],direction:[null,'ltr'],letterSpacing:[null,'0px'],wordSpacing:[null,'0px'],fontKerning:[null,'auto'],textRendering:[null,'auto']};
const POSITIVE = new Set(['lineWidth','miterLimit']);
class CanvasRenderingContext2D {
  constructor(canvas) { Object.defineProperty(this,'canvas',{value:canvas,enumerable:true}); this._reset(); }
  _reset() { this._s = Object.fromEntries(Object.entries(STATE).map(([k,v])=>[k,v[1]])); this._s.dash = []; this._m = [1,0,0,1,0,0]; this._moved = false; this._stack = []; this._p = []; this._pm = '1,0,0,1,0,0'; }
  _d(...op) { if (this._moved) { this._moved = false; draw(this.canvas._id,'m',...this._m); } draw(this.canvas._id,...op); }
  _add(...c) { const k = this._m.join(); if (k !== this._pm) { this._pm = k; this._p.push(['M',...this._m]); } this._p.push(c); }
  save() { draw(this.canvas._id,'m',...this._m); this._moved = false; this._stack.push([{...this._s},[...this._m]]); draw(this.canvas._id,'save'); } restore() { const s = this._stack.pop(); if (!s) return; [this._s,this._m] = s; this._moved = false; draw(this.canvas._id,'restore'); }
  reset() { this.canvas._size(); }
  _t(m) { if (m.every(Number.isFinite)) { this._m = m; this._moved = true; } }
  translate(x,y) { this._t(mul(this._m,[1,0,0,1,+x,+y])); } scale(x,y) { this._t(mul(this._m,[+x,0,0,+y,0,0])); } rotate(a) { const c = Math.cos(a), s = Math.sin(a); this._t(mul(this._m,[c,s,-s,c,0,0])); } transform(...m) { this._t(mul(this._m,m.map(Number))); } setTransform(a,...m) { this._t(typeof a === 'object' && a ? [a.a ?? 1,a.b ?? 0,a.c ?? 0,a.d ?? 1,a.e ?? 0,a.f ?? 0] : a === undefined ? [1,0,0,1,0,0] : [+a,...m.map(Number)]); } resetTransform() { this._t([1,0,0,1,0,0]); } getTransform() { return new DOMMatrix(this._m); }
  beginPath() { this._p = []; this._pm = '1,0,0,1,0,0'; }
  _path(a,b) { return a instanceof Path2D ? [[['M',...this._m],...a._p],b] : [this._p,a]; }
  fill(a,b) { const [p,rule] = this._path(a,b); if (p.length) this._d('fill',p,rule === 'evenodd'); } stroke(a) { const [p] = this._path(a); if (p.length) this._d('stroke',p); } clip(a,b) { const [p,rule] = this._path(a,b); this._d('clip',p,rule === 'evenodd'); }
  fillRect(x,y,w,h) { this._d('rect',+x,+y,+w,+h); } clearRect(x,y,w,h) { this._d('clear',+x,+y,+w,+h); } strokeRect(x,y,w,h) { this._d('stroke',[['M',...this._m],['r',+x,+y,+w,+h]]); }
  fillText(t,x,y) { this._d('text',String(t),+x,+y,false); } strokeText(t,x,y) { this._d('text',String(t),+x,+y,true); }
  measureText(t) { const z = fontSize(this._s.font), w = [...String(t)].length*z*.55; return {width:w,actualBoundingBoxLeft:0,actualBoundingBoxRight:w,actualBoundingBoxAscent:z*.72,actualBoundingBoxDescent:z*.2,fontBoundingBoxAscent:z*.9,fontBoundingBoxDescent:z*.25,emHeightAscent:z*.8,emHeightDescent:z*.2,hangingBaseline:z*.7,alphabeticBaseline:0,ideographicBaseline:-z*.2}; }
  setLineDash(d) { d = [...d].map(Number); if (d.some(v=>!(v >= 0) || v === Infinity)) return; this._s.dash = d.length%2 ? [...d,...d] : d; draw(this.canvas._id,'set','dash',this._s.dash); } getLineDash() { return [...this._s.dash]; }
  createLinearGradient(...v) { return new CanvasGradient('linear',v.map(Number)); } createRadialGradient(...v) { return new CanvasGradient('radial',v.map(Number)); } createConicGradient(a,x,y) { return new CanvasGradient('conic',[+x,+y,+a]); } createPattern(v,r) { const from = pictureOf(v); return from ? new CanvasPattern(from,r) : null; }
  drawImage(v,...at) { const from = pictureOf(v); if (from) this._d('image',from,at.map(Number)); }
  createImageData(a,b) { return typeof a === 'object' ? new ImageData(a.width,a.height) : new ImageData(Math.abs(a),Math.abs(b)); }
  getImageData(x,y,w,h) { if (!w || !h) throw new DOMException('The size is zero.','IndexSizeError'); w = Math.abs(w|0); h = Math.abs(h|0); if (w*h > 1.7e7) throw new RangeError('Too large'); const d = new ImageData(w,h); flushDrawing(); const got = bytesHost('read',JSON.stringify([this.canvas._id,x|0,y|0,w,h]),d.data.buffer); if (got instanceof ArrayBuffer) d.data.set(new Uint8Array(got)); if (got === false) throw new DOMException('This canvas holds a picture from another site.','SecurityError'); return d; }
  putImageData(d,x,y,...part) { flushDrawing(); const {data} = d, whole = data.byteOffset === 0 && data.byteLength === data.buffer.byteLength ? data.buffer : data.slice().buffer; if (!drawing.length) call('drew'); bytesHost('write',JSON.stringify([this.canvas._id,x|0,y|0,d.width,d.height,part.length ? part.map(v=>v|0) : undefined]),whole); }
  isPointInPath(a,b,c) { const [path,x,y] = a instanceof Path2D ? [a._p,b,c] : [this._p,a,b]; let hit = false, px = 0, py = 0, sx = 0, sy = 0, m = [1,0,0,1,0,0]; const T = (a,b)=>[m[0]*a+m[2]*b+m[4],m[1]*a+m[3]*b+m[5]], edge = (nx,ny)=>{ if ((py > y) !== (ny > y) && x < (nx-px)*(y-py)/(ny-py)+px) hit = !hit; px = nx; py = ny; }; for (const [op,...v] of path) { if (op === 'M') m = v; else if (op === 'm') { [px,py] = [sx,sy] = T(v[0],v[1]); } else if (op === 'z') edge(sx,sy); else if (op === 'r') { [px,py] = T(v[0],v[1]); edge(...T(v[0]+v[2],v[1])); edge(...T(v[0]+v[2],v[1]+v[3])); edge(...T(v[0],v[1]+v[3])); edge(...T(v[0],v[1])); } else if (op === 'a') { for (let i = 0; i <= 24; i++) { const t = v[5]+(v[6]-v[5])*i/24, [ax,ay] = T(v[0]+v[2]*Math.cos(t),v[1]+v[3]*Math.sin(t)); if (i || op !== path.find(p=>p[0] !== 'M')?.[0]) edge(ax,ay); else { px = sx = ax; py = sy = ay; } } } else edge(...T(v.at(-2),v.at(-1))); } edge(sx,sy); return hit; } isPointInStroke() { return false; }
  getContextAttributes() { return {alpha:true,desynchronized:false,colorSpace:'srgb',willReadFrequently:false}; } isContextLost() { return false; } drawFocusIfNeeded() {}
}
const fontSize = f=>{ const m = /([\d.]+)(px|pt|em|rem|%)/.exec(f); return m ? m[1]*({px:1,pt:4/3,em:16,rem:16,'%':.16}[m[2]]) : 10; };
mix(CanvasRenderingContext2D,pathMixin);
for (const [k,[wire,first]] of Object.entries(STATE)) Object.defineProperty(CanvasRenderingContext2D.prototype,k,{enumerable:true,configurable:true,get() { return this._s[k]; },set(v) {
  if (typeof first === 'number') { v = +v; if (!Number.isFinite(v) || (POSITIVE.has(k) && v <= 0) || (k === 'globalAlpha' && (v < 0 || v > 1))) return; } else if (typeof first === 'boolean') v = !!v; else if (!(v instanceof CanvasGradient) && !(v instanceof CanvasPattern)) v = String(v); else if (wire !== 'fill' && wire !== 'stroke') return;
  if (k === 'font' && !/\d/.test(v)) return;
  if (this._s[k] === v && typeof v !== 'object') return;
  this._s[k] = v;
  if (wire) draw(this.canvas._id,'set',wire,typeof v === 'object' ? v._use() : k === 'font' ? fontSize(v) : v);
}});
const canvasMixin = {
  getContext(kind) { if (kind !== '2d') return null; canvasUsed = true; if (!this._context) { touch(); this._context = new CanvasRenderingContext2D(this); draw(this._id,'size',this.width,this.height); } return this._context; },
  _size() { if (this._context) { this._context._reset(); draw(this._id,'size',this.width,this.height); } },
  toDataURL() { flushDrawing(); const p = call('png',this._id); if (p === null) throw new DOMException('This canvas holds a picture from another site.','SecurityError'); return 'data:image/png;base64,'+p; },
  toBlob(f) { const b = new Blob([fromB64(this.toDataURL().slice(22))],{type:'image/png'}); setTimeout(()=>f(b),0); }, convertToBlob() { return Promise.resolve(new Blob([fromB64(this.toDataURL().slice(22))],{type:'image/png'})); }, transferControlToOffscreen() { return this; }, captureStream() { throw new DOMException('Not supported','NotSupportedError'); }, transferToImageBitmap() { return new ImageBitmap({canvas:this._id},this.width,this.height); },
};
define('HTMLCanvasElement','canvas',canvasMixin);
const side = (k,d)=>({configurable:true,enumerable:true,get() { const v = parseInt(this._attributes[k]); return v >= 0 ? v : d; },set(v) { v = Math.max(0,v|0); this.setAttribute(k,v); this._size(); }});
Object.defineProperty(classes.HTMLCanvasElement.prototype,'width',side('width',300)); Object.defineProperty(classes.HTMLCanvasElement.prototype,'height',side('height',150));
Object.defineProperty(classes.HTMLCanvasElement.prototype,'getBoundingClientRect',{configurable:true,value() { const s = this._attributes.style ?? '', px = k=>parseFloat(new RegExp('(?:^|[;\\s])'+k+'\\s*:\\s*([\\d.]+)px').exec(s)?.[1]), w = this.isConnected ? px('width') || this.width : 0, h = this.isConnected ? px('height') || w*this.height/(this.width || 1) : 0; return {x:0,y:0,left:0,top:0,right:w,bottom:h,width:w,height:h,toJSON() { return {}; }}; }});
class OffscreenCanvas extends EventTarget { constructor(w,h) { super(); this._id = ++serial; this._w = w|0; this._h = h|0; } get width() { return this._w; } set width(v) { this._w = v|0; this._size(); } get height() { return this._h; } set height(v) { this._h = v|0; this._size(); } } mix(OffscreenCanvas,canvasMixin);
class ImageBitmap { constructor(from,w,h) { this._from = from; this.width = w; this.height = h; } close() {} }
const createImageBitmap = async v=>{ if (v instanceof ImageData) { const c = new OffscreenCanvas(v.width,v.height); c.getContext('2d').putImageData(v,0,0); return new ImageBitmap({canvas:c._id},v.width,v.height); } if (v instanceof Blob) { const i = create('img'); await new Promise((yes,no)=>{ i.onload = yes; i.onerror = ()=>no(new DOMException('The picture could not be read.','InvalidStateError')); i._attributes.src = 'data:'+(v.type || 'image/png')+';base64,'+btoa(Array.from(v._b,c=>String.fromCharCode(c)).join('')); load(i); }); return new ImageBitmap({url:i._bitmap.url},i._bitmap.width,i._bitmap.height); } const from = pictureOf(v); if (!from) throw new DOMException('The picture is not loaded.','InvalidStateError'); return new ImageBitmap(from,v.naturalWidth || v.width,v.naturalHeight || v.height); };
const loads = new Map();
function load(img) { const id = ++ticket; img._loading = true; loads.set(id,img); call('image',{id,url:img.src,cors:img._attributes.crossorigin !== undefined}); }
Object.assign(classes,{CanvasRenderingContext2D,OffscreenCanvasRenderingContext2D:CanvasRenderingContext2D,CanvasGradient,CanvasPattern,Path2D,ImageData,DOMMatrix,DOMMatrixReadOnly:DOMMatrix,OffscreenCanvas,ImageBitmap,DOMPoint:class { constructor(x = 0,y = 0,z = 0,w = 1) { Object.assign(this,{x,y,z,w}); } },DOMRect:class { constructor(x = 0,y = 0,width = 0,height = 0) { Object.assign(this,{x,y,width,height,left:x,top:y,right:x+width,bottom:y+height}); } }});

define('HTMLDetailsElement','details',{},'','open'); define('HTMLDialogElement','dialog',{show() { this.open = true; },showModal() { this.open = true; },close(v) { if (!this.open) return; this.open = false; if (v !== undefined) this.returnValue = v; fire(this,new Event('close')); },returnValue:''},'','open');
define('HTMLLabelElement','label',{get control() { return this._attributes.for ? document.getElementById(this._attributes.for) : this.querySelector('input,select,textarea,button'); },get form() { return formOf(this); }},'htmlFor:for'); define('HTMLMetaElement','meta',{},'name content httpEquiv:http-equiv'); define('HTMLBaseElement','base',{},'target'); Object.defineProperty(classes.HTMLBaseElement.prototype,'href',absolute('href'));
define('HTMLTableElement','table',{get rows() { return this.querySelectorAll('tr'); },get tBodies() { return this.querySelectorAll('tbody'); },get tHead() { return this.querySelector('thead'); },createTBody() { return this.appendChild(create('tbody')); },createTHead() { return this.tHead ?? this.appendChild(create('thead')); },insertRow(i = -1) { const b = this.tBodies[0] ?? this.createTBody(), r = create('tr'); b.insertBefore(r,b.children[i] ?? null); return r; },deleteRow(i) { this.rows.at(i)?.remove(); }});
define('HTMLTableRowElement','tr',{get cells() { return list(this.children); },get rowIndex() { return this.closest('table')?.rows.indexOf(this) ?? -1; },insertCell(i = -1) { const c = create('td'); this.insertBefore(c,this.children[i] ?? null); return c; }}); define('HTMLTableSectionElement','tbody thead tfoot',{get rows() { return list(this.children); },insertRow(i = -1) { const r = create('tr'); this.insertBefore(r,this.children[i] ?? null); return r; }}); define('HTMLTableCellElement','td th',{get colSpan() { return parseInt(this._attributes.colspan) || 1; },set colSpan(v) { this.setAttribute('colspan',v); },get rowSpan() { return parseInt(this._attributes.rowspan) || 1; },set rowSpan(v) { this.setAttribute('rowspan',v); }});
define('HTMLProgressElement','progress',{},'value max'); define('HTMLOListElement','ol',{},'start type'); define('HTMLSlotElement','slot',{assignedNodes() { const h = this.getRootNode()._host; return h ? [...h._all()].filter(n=>slotOf(n) === (this._attributes.name ?? '')) : []; },assignedElements() { return this.assignedNodes().filter(n=>n.nodeType === 1); }},'name');
for (const [n,t] of Object.entries({HTMLDivElement:'div',HTMLSpanElement:'span',HTMLParagraphElement:'p',HTMLHeadingElement:'h1 h2 h3 h4 h5 h6',HTMLUListElement:'ul',HTMLLIElement:'li',HTMLPreElement:'pre',HTMLHRElement:'hr',HTMLBRElement:'br',HTMLHeadElement:'head',HTMLBodyElement:'body',HTMLHtmlElement:'html',HTMLTitleElement:'title',HTMLFieldSetElement:'fieldset',HTMLLegendElement:'legend',HTMLOptGroupElement:'optgroup',HTMLPictureElement:'picture',HTMLSourceElement:'source',HTMLQuoteElement:'blockquote q',HTMLDListElement:'dl',HTMLUnknownElement:'unknown'})) define(n,t);
const slotOf = n=>n.nodeType === 1 ? n._attributes.slot ?? '' : '';
function create(tag,ns = HTML_NS,quiet) {
  const C = ns === HTML_NS ? tags[tag] ?? HTMLElement : SVGElement, el = new C(tag,ns);
  if (!quiet && ns === HTML_NS && custom.has(tag)) upgrade(el);
  return el;
}

// ---- document -------------------------------------------------------------------

class Document extends Node {
  get nodeType() { return 9; } get nodeName() { return '#document'; }
  get documentElement() { return this.firstElementChild; } get head() { return this.querySelector('head'); } get body() { return this.documentElement?.children.find(n=>n._tag === 'body') ?? null; } set body(v) { this.body.replaceWith(v); }
  get doctype() { return null; } get defaultView() { return this === document ? globalThis : null; } get contentType() { return 'text/html'; } get compatMode() { return 'CSS1Compat'; } get characterSet() { return 'UTF-8'; } get charset() { return 'UTF-8'; } get inputEncoding() { return 'UTF-8'; }
  get URL() { return location.href; } get documentURI() { return location.href; } get baseURI() { const b = this.querySelector('base[href]'); try { return b ? new URL(b._attributes.href,location.href).href : location.href; } catch { return location.href; } } get domain() { return location.hostname; } set domain(v) {} get referrer() { return ''; } get location() { return location; } set location(v) { location.href = v; }
  get title() { return (this.querySelector('title')?.textContent ?? '').replace(/\s+/g,' ').trim(); } set title(v) { let t = this.querySelector('title'); if (!t) this.head?.append(t = create('title')); t.textContent = v; }
  get cookie() { return call('cookie'); } set cookie(v) { call('cookie',String(v)); }
  get activeElement() { return this._active?.isConnected ? this._active : this.body; } hasFocus() { return true; } get hidden() { return false; } get visibilityState() { return 'visible'; }
  get readyState() { return this._ready ?? 'loading'; } get currentScript() { return this._script ?? null; } get scrollingElement() { return this.documentElement; }
  get forms() { return this.querySelectorAll('form'); } get images() { return this.querySelectorAll('img'); } get links() { return this.querySelectorAll('a[href]'); } get scripts() { return this.querySelectorAll('script'); } get anchors() { return this.querySelectorAll('a[name]'); } get all() { return this.getElementsByTagName('*'); }
  get styleSheets() { return list(this.querySelectorAll('style').map(s=>s.sheet)); } get adoptedStyleSheets() { return this._adopted ?? []; } set adoptedStyleSheets(v) { this._adopted = v; touch(); } get fonts() { return {ready:Promise.resolve(),load:()=>Promise.resolve([]),check:()=>true,add() {},addEventListener() {},forEach() {}}; }
  createElement(tag) { return create(String(tag).toLowerCase()); } createElementNS(ns,tag) { return create(ns === HTML_NS || !ns ? tag.toLowerCase() : tag,ns || HTML_NS); } createTextNode(t) { return new Text(t); } createComment(t) { return new Comment(t); } createDocumentFragment() { return new DocumentFragment(); } createAttribute(n) { return {name:n,value:''}; } createCDATASection(t) { return new Text(t); } createProcessingInstruction(a,b) { return new Comment(a+' '+b); }
  createEvent(kind) { const C = {customevent:CustomEvent,mouseevent:MouseEvent,mouseevents:MouseEvent,keyboardevent:KeyboardEvent,uievent:UIEvent,uievents:UIEvent}[kind.toLowerCase()] ?? Event; return new C(''); }
  createRange() { return new Range(); } getSelection() { return selection; } execCommand() { return false; } queryCommandSupported() { return false; } elementFromPoint() { return this.body; } elementsFromPoint() { return [this.body]; }
  importNode(n,deep) { const c = n.cloneNode(deep); if (custom.size) each(c,e=>{ if (e._tag && custom.has(e._tag)) upgrade(e); }); return c; } adoptNode(n) { n._parent?.removeChild(n); return n; } getElementsByName(n) { return this.querySelectorAll('[name="'+n+'"]'); }
  createTreeWalker(root,show = -1,filter) { return new TreeWalker(root,show,filter); } createNodeIterator(root,show = -1,filter) { const w = new TreeWalker(root,show,filter); let first = true; return {root,nextNode() { if (first) { first = false; if (w._ok(root)) return root; } return w.nextNode(); },previousNode:()=>w.previousNode()}; }
  write(...s) { const nodes = parse(s.join(''),false), at = this._script; for (const n of nodes) if (at?.isConnected) at._parent.insertBefore(n,at); else this.body?.append(n); } writeln(...s) { this.write(...s,'\n'); } open() { return this; } close() {}
  get implementation() { return {createHTMLDocument(t = '') { const d = new Document(); d.append(adopt(html.parseHTML('<title>'+t+'</title>').root,HTML_NS,true)); return d; },hasFeature:()=>true,createDocument:()=>new Document(),createDocumentType:()=>new DocumentType()}; }
  // Enough XPath for the one question libraries ask: which elements have an
  // attribute that starts with this?
  evaluate(path,root = this) { const starts = [...String(path).matchAll(/starts-with\(\s*name\(\)\s*,\s*["']([^"']+)["']/g)].map(m=>m[1]), hits = []; if (starts.length) descend(root,n=>{ if (Object.keys(n._attributes).some(k=>starts.some(s=>k.startsWith(s)))) hits.push(n); }); let i = 0; return {iterateNext:()=>hits[i++] ?? null,snapshotLength:hits.length,snapshotItem:n=>hits[n] ?? null,singleNodeValue:hits[0] ?? null}; }
  createExpression(path) { return {evaluate:root=>this.evaluate(path,root)}; }
  startViewTransition(f) { const p = Promise.resolve(f?.()); return {finished:p,ready:p,updateCallbackDone:p,skipTransition() {}}; } _copy() { return new Document(); }
}
mix(Document,parentMixin); handlers(Document.prototype,[...TYPES,'readystatechange','visibilitychange','DOMContentLoaded']); classes.Document = classes.HTMLDocument = Document;
class TreeWalker {
  constructor(root,show,filter) { this.root = this.currentNode = root; this.whatToShow = show; this.filter = filter; }
  _ok(n) { return this._test(n) === 1; } _test(n) { if (!(this.whatToShow>>>0&1<<(n.nodeType-1))) return 3; const f = this.filter; return f ? (typeof f === 'function' ? f(n) : f.acceptNode(n)) : 1; }
  nextNode() { let n = this.currentNode, skip = false; for (;;) { if (!skip && n._first) n = n._first; else { while (n && n !== this.root && !n._next) n = n._parent; if (!n || n === this.root) return null; n = n._next; } const t = this._test(n); if (t === 1) return this.currentNode = n; skip = t === 2; } }
  previousNode() { let n = this.currentNode; while (n !== this.root) { if (n._before) { n = n._before; while (n._last) n = n._last; } else n = n._parent; if (!n) return null; if (this._ok(n)) return this.currentNode = n; } return null; }
  _go(n,step) { for (; n; n = n[step]) if (this._ok(n)) return this.currentNode = n; return null; }
  firstChild() { return this._go(this.currentNode._first,'_next'); } lastChild() { return this._go(this.currentNode._last,'_before'); } nextSibling() { return this._go(this.currentNode._next,'_next'); } previousSibling() { return this._go(this.currentNode._before,'_before'); } parentNode() { const p = this.currentNode._parent; return p && p !== this.root ? this.currentNode = p : null; }
}
class Range { constructor() { this.collapsed = true; this.startContainer = this.endContainer = document; this.startOffset = this.endOffset = 0; } setStart(n,o) { this.startContainer = n; this.startOffset = o; } setEnd(n,o) { this.endContainer = n; this.endOffset = o; } setStartBefore(n) { this._from = n; } setStartAfter(n) { this._from = n._next; } setEndBefore() {} setEndAfter(n) { this._to = n; } selectNode(n) { this._from = this._to = n; } selectNodeContents(n) { this._from = n._first; this._to = n._last; } collapse() {} cloneRange() { return Object.assign(new Range(),this); } getBoundingClientRect() { return document.body.getBoundingClientRect(); } getClientRects() { return []; } createContextualFragment(s) { const f = new DocumentFragment(); for (const n of parse(s,false)) link(f,n); return f; } deleteContents() { let n = this._from; while (n) { const next = n === this._to ? null : n._next; n.remove(); n = next; } } insertNode(n) { this._from?.before(n); } detach() {} toString() { return ''; } get commonAncestorContainer() { return this.startContainer; } }
const selection = {rangeCount:0,isCollapsed:true,type:'None',anchorNode:null,focusNode:null,removeAllRanges() {},addRange() {},getRangeAt() { return new Range(); },toString() { return ''; },collapse() {},selectAllChildren() {}};

// ---- timers, requests and the rest of window ---------------------------------------

const timers = new Map(), pending = new Map();
let ticket = 0;
const timer = (repeat,min = 0)=>(fn,ms = 0,...args)=>{ const id = ++ticket; timers.set(id,{fn,args,repeat,ms:Math.max(min,+ms || 0)}); call('timer',[id,Math.max(min,+ms || 0)]); return id; };
const setTimeout = timer(false), setInterval = timer(true,20), clearTimeout = id=>{ timers.delete(+id); };
const frame = timer(false,33), performance = Object.assign(Object.create(listening),{now:()=>call('now'),timeOrigin:Date.now(),mark(name) { return {name}; },measure(name) { return {name,duration:0}; },clearMarks() {},clearMeasures() {},getEntriesByType:()=>[],getEntriesByName:()=>[],getEntries:()=>[],timing:{navigationStart:Date.now()},navigation:{type:0},toJSON:()=>({})});
const queueMicrotask = fn=>{ Promise.resolve().then(()=>{ try { fn(); } catch (error) { report(error); } }); };

class URLSearchParams {
  constructor(init = '') {
    this._l = [];
    if (typeof init === 'object' && init !== null) for (const [k,v] of init[Symbol.iterator] ? init : Object.entries(init)) this._l.push([String(k),String(v)]);
    else for (const p of String(init).replace(/^\?/,'').split('&')) if (p) { const i = p.indexOf('='), d = s=>{ s = s.replace(/\+/g,' '); try { return decodeURIComponent(s); } catch { return s; } }; this._l.push(i < 0 ? [d(p),''] : [d(p.slice(0,i)),d(p.slice(i+1))]); }
  }
  _did() { if (this._url) this._url._query(this.toString()); }
  get(k) { return this._l.find(p=>p[0] === k)?.[1] ?? null; } getAll(k) { return this._l.filter(p=>p[0] === k).map(p=>p[1]); } has(k) { return this._l.some(p=>p[0] === k); } get size() { return this._l.length; }
  append(k,v) { this._l.push([String(k),String(v)]); this._did(); } set(k,v) { const i = this._l.findIndex(p=>p[0] === k); if (i < 0) this._l.push([String(k),String(v)]); else { this._l[i][1] = String(v); this._l = this._l.filter((p,n)=>n <= i || p[0] !== k); } this._did(); } delete(k) { this._l = this._l.filter(p=>p[0] !== k); this._did(); } sort() { this._l.sort((a,b)=>a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0); this._did(); }
  forEach(f,t) { for (const [k,v] of this._l) f.call(t,v,k,this); } keys() { return this._l.map(p=>p[0])[Symbol.iterator](); } values() { return this._l.map(p=>p[1])[Symbol.iterator](); } entries() { return this._l.map(p=>[...p])[Symbol.iterator](); } [Symbol.iterator]() { return this.entries(); }
  toString() { const e = s=>encodeURIComponent(s).replace(/%20/g,'+').replace(/[!'()~]/g,c=>'%'+c.charCodeAt(0).toString(16).toUpperCase()); return this._l.map(([k,v])=>e(k)+'='+e(v)).join('&'); }
}
class URL {
  constructor(url,base) { const p = call('url',[String(url),base === undefined ? undefined : String(base)]); if (!p) throw new TypeError("Invalid URL: '"+url+"'"); this._p = p; }
  static canParse(u,b) { return !!call('url',[String(u),b === undefined ? undefined : String(b)]); } static parse(u,b) { try { return new URL(u,b); } catch { return null; } } static createObjectURL() { return 'blob:carrier/'+(++ticket); } static revokeObjectURL() {}
  _query(s) { this._p = call('url',[this._p.href,undefined,'search',s]) ?? this._p; }
  get searchParams() { if (!this._s) { this._s = new URLSearchParams(this._p.search); this._s._url = this; } return this._s; } get origin() { return this._p.origin; } toString() { return this._p.href; } toJSON() { return this._p.href; }
}
for (const k of ['href','protocol','host','hostname','port','pathname','search','hash','username','password']) Object.defineProperty(URL.prototype,k,{enumerable:true,configurable:true,get() { return this._p[k]; },set(v) { const p = call('url',[this._p.href,undefined,k,String(v)]); if (!p) { if (k === 'href') throw new TypeError('Invalid URL'); return; } this._p = p; if (this._s && (k === 'search' || k === 'href')) this._s._l = new URLSearchParams(p.search)._l; }});

const utf8 = s=>{ const out = []; for (const ch of String(s)) { let c = ch.codePointAt(0); if (c >= 0xd800 && c < 0xe000) c = 0xfffd; if (c < 128) out.push(c); else if (c < 2048) out.push(192|c>>6,128|c&63); else if (c < 65536) out.push(224|c>>12,128|c>>6&63,128|c&63); else out.push(240|c>>18,128|c>>12&63,128|c>>6&63,128|c&63); } return Uint8Array.from(out); };
const unutf8 = b=>{ let s = ''; for (let i = 0; i < b.length;) { const c = b[i++], n = c < 128 ? 0 : c >= 240 ? 3 : c >= 224 ? 2 : c >= 192 ? 1 : -1; if (n < 0) { s += '\ufffd'; continue; } let v = n ? c&(63>>n) : c; for (let k = 0; k < n; k++) v = v<<6|b[i++]&63; s += v <= 0x10ffff ? String.fromCodePoint(v) : '\ufffd'; } return s; };
const bytes = v=>v instanceof ArrayBuffer ? new Uint8Array(v) : ArrayBuffer.isView(v) ? new Uint8Array(v.buffer,v.byteOffset,v.byteLength) : utf8(v);
class TextEncoder { get encoding() { return 'utf-8'; } encode(s = '') { return utf8(s); } encodeInto(s,into) { const b = utf8(s).slice(0,into.length); into.set(b); return {read:s.length,written:b.length}; } }
class TextDecoder { constructor(l = 'utf-8') { this.encoding = String(l).toLowerCase(); } decode(b) { return b ? unutf8(bytes(b)).replace(/^\ufeff/,'') : ''; } }
const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const btoa = s=>{ s = String(s); let o = ''; for (let i = 0; i < s.length; i += 3) { const a = s.charCodeAt(i), b = s.charCodeAt(i+1), c = s.charCodeAt(i+2); if (a > 255 || b > 255 || c > 255) throw new DOMException('The string contains characters outside Latin1.','InvalidCharacterError'); const n = a<<16|(b||0)<<8|(c||0); o += B64[n>>18]+B64[n>>12&63]+(i+1 < s.length ? B64[n>>6&63] : '=')+(i+2 < s.length ? B64[n&63] : '='); } return o; };
const atob = s=>{ s = String(s).replace(/[\s=]/g,''); let o = '', n = 0, k = 0; for (const c of s) { const v = B64.indexOf(c); if (v < 0) throw new DOMException('Not valid base64.','InvalidCharacterError'); n = n<<6|v; k += 6; if (k >= 8) { k -= 8; o += String.fromCharCode(n>>k&255); } } return o; };

class AbortSignal extends EventTarget { constructor() { super(); this.aborted = false; this.reason = undefined; this.onabort = null; } throwIfAborted() { if (this.aborted) throw this.reason; } static abort(r) { const c = new AbortController(); c.abort(r); return c.signal; } static timeout(ms) { const c = new AbortController(); setTimeout(()=>c.abort(new DOMException('The operation timed out.','TimeoutError')),ms); return c.signal; } static any(l) { const c = new AbortController(); for (const s of l) if (s.aborted) c.abort(s.reason); else s.addEventListener('abort',()=>c.abort(s.reason)); return c.signal; } }
class AbortController { constructor() { this.signal = new AbortSignal(); } abort(reason = new DOMException('The operation was aborted.','AbortError')) { const s = this.signal; if (s.aborted) return; s.aborted = true; s.reason = reason; const e = new Event('abort'); s.onabort?.(e); s.dispatchEvent(e); } }
class Blob { constructor(parts = [],o = {}) { const l = parts.map(p=>p instanceof Blob ? p._b : bytes(p)); this._b = new Uint8Array(l.reduce((n,b)=>n+b.length,0)); let at = 0; for (const b of l) { this._b.set(b,at); at += b.length; } this.type = o.type ?? ''; } get size() { return this._b.length; } text() { return Promise.resolve(unutf8(this._b)); } arrayBuffer() { return Promise.resolve(this._b.slice().buffer); } slice(a,b,t) { const c = new Blob([],{type:t}); c._b = this._b.slice(a,b); return c; } }
class File extends Blob { constructor(p,name,o) { super(p,o); this.name = name; this.lastModified = Date.now(); } }
class FormData {
  constructor(form,by) { this._l = []; if (form) for (const n of form.elements) { if (!n.name || n.disabled) continue; if (n._tag === 'button' || ['submit','button','reset','image','file'].includes(n.type)) { if (n !== by) continue; } if (['checkbox','radio'].includes(n.type) && !n.checked) continue; if (n._tag === 'select') for (const o of n.selectedOptions) this._l.push([n.name,o.value]); else this._l.push([n.name,n.value]); } }
  append(k,v) { this._l.push([String(k),v instanceof Blob ? v : String(v)]); } set(k,v) { this.delete(k); this.append(k,v); } delete(k) { this._l = this._l.filter(p=>p[0] !== k); } get(k) { return this._l.find(p=>p[0] === k)?.[1] ?? null; } getAll(k) { return this._l.filter(p=>p[0] === k).map(p=>p[1]); } has(k) { return this._l.some(p=>p[0] === k); } forEach(f) { for (const [k,v] of this._l) f(v,k,this); } entries() { return this._l[Symbol.iterator](); } keys() { return this._l.map(p=>p[0])[Symbol.iterator](); } values() { return this._l.map(p=>p[1])[Symbol.iterator](); } [Symbol.iterator]() { return this.entries(); }
}
class Headers {
  constructor(init) { this._m = new Map(); if (init) for (const [k,v] of init[Symbol.iterator] ? init : Object.entries(init)) this.append(k,v); }
  append(k,v) { k = String(k).toLowerCase(); this._m.set(k,this._m.has(k) ? this._m.get(k)+', '+v : String(v)); } set(k,v) { this._m.set(String(k).toLowerCase(),String(v)); } get(k) { return this._m.get(String(k).toLowerCase()) ?? null; } has(k) { return this._m.has(String(k).toLowerCase()); } delete(k) { this._m.delete(String(k).toLowerCase()); } forEach(f) { for (const [k,v] of this._m) f(v,k,this); } entries() { return this._m.entries(); } keys() { return this._m.keys(); } values() { return this._m.values(); } getSetCookie() { return []; } [Symbol.iterator]() { return this._m.entries(); }
}
function pack(body,headers) {
  if (body === undefined || body === null) return;
  const type = t=>{ if (!headers.has('content-type')) headers.set('content-type',t); };
  if (body instanceof URLSearchParams) { type('application/x-www-form-urlencoded;charset=UTF-8'); return body.toString(); }
  if (body instanceof FormData) { const edge = '----carrier'+(++ticket)+Date.now().toString(36); headers.set('content-type','multipart/form-data; boundary='+edge); return body._l.map(([k,v])=>'--'+edge+'\r\nContent-Disposition: form-data; name="'+k.replace(/["\r\n]/g,encodeURIComponent)+'"'+(v instanceof Blob ? '; filename="blob"' : '')+'\r\n\r\n'+(v instanceof Blob ? unutf8(v._b) : v)+'\r\n').join('')+'--'+edge+'--\r\n'; }
  if (body instanceof Blob) { if (body.type) type(body.type); return unutf8(body._b); }
  if (typeof body !== 'string' && (body instanceof ArrayBuffer || ArrayBuffer.isView(body))) return unutf8(bytes(body));
  type('text/plain;charset=UTF-8');
  return String(body);
}
const bodyMixin = {
  _take() { if (this.bodyUsed) return Promise.reject(new TypeError('Body has already been read')); this.bodyUsed = true; return Promise.resolve(this._body ?? new Uint8Array()); },
  text() { return this._take().then(unutf8).then(s=>s.replace(/^\ufeff/,'')); }, json() { return this.text().then(JSON.parse); }, arrayBuffer() { return this._take().then(b=>b.slice().buffer); }, bytes() { return this._take(); }, blob() { return this._take().then(b=>new Blob([b],{type:this.headers.get('content-type') ?? ''})); }, formData() { return this.text().then(t=>{ const f = new FormData(); for (const [k,v] of new URLSearchParams(t)) f.append(k,v); return f; }); },
  get body() { if (!this._body) return null; const self = this; return {locked:false,cancel() { return Promise.resolve(); },getReader() { let done = false; return {read() { if (done) return Promise.resolve({done:true,value:undefined}); done = true; return self._take().then(value=>({done:false,value})); },cancel() { return Promise.resolve(); },releaseLock() {}}; },pipeThrough() { throw new TypeError('Streams are not supported'); },async *[Symbol.asyncIterator]() { yield await self._take(); }}; },
};
class Request { constructor(input,o = {}) { const from = input instanceof Request ? input : {}; this.url = from.url ?? new URL(String(input),document.baseURI).href; this.method = (o.method ?? from.method ?? 'GET').toUpperCase(); this.headers = new Headers(o.headers ?? from.headers); this.credentials = o.credentials ?? from.credentials ?? 'same-origin'; this.mode = o.mode ?? from.mode ?? 'cors'; this.signal = o.signal ?? from.signal ?? new AbortSignal(); this.cache = 'default'; this.redirect = o.redirect ?? 'follow'; this.bodyUsed = false; const b = pack(o.body,this.headers); this._sent = b ?? from._sent; this._body = b === undefined ? from._body : utf8(b); } clone() { return new Request(this); } }
class Response { constructor(body,o = {}) { this.headers = new Headers(o.headers); const b = body instanceof Blob ? body._b : body === undefined || body === null ? undefined : bytes(typeof body === 'string' || body instanceof ArrayBuffer || ArrayBuffer.isView(body) ? body : pack(body,this.headers)); this._body = b; this.status = o.status ?? 200; this.statusText = o.statusText ?? ''; this.ok = this.status >= 200 && this.status < 300; this.url = o.url ?? ''; this.type = 'basic'; this.redirected = !!o.redirected; this.bodyUsed = false; } clone() { const r = new Response(undefined,this); r._body = this._body; r.headers = new Headers(this.headers); r.type = this.type; return r; } static json(v,o = {}) { return new Response(JSON.stringify(v),{...o,headers:{'content-type':'application/json',...o.headers}}); } static error() { const r = new Response(); r.type = 'error'; r.status = 0; return r; } static redirect(url,status = 302) { return new Response(null,{status,headers:{location:url}}); } }
mix(Request,bodyMixin); mix(Response,bodyMixin);
const fromB64 = s=>{ const t = atob(s), b = new Uint8Array(t.length); for (let i = 0; i < t.length; i++) b[i] = t.charCodeAt(i); return b; };
const made = r=>{ const out = new Response(undefined,{status:r.status,headers:r.headers,url:r.url,redirected:r.redirected}); out._body = r.text !== undefined ? utf8(r.text) : fromB64(r.b64); out._text = r.text; if (r.opaque) { out.type = 'opaque'; out.status = 0; out.ok = false; out._body = undefined; } return out; };
Object.defineProperty(Response.prototype,'text',{value() { if (this._text !== undefined && !this.bodyUsed) { this.bodyUsed = true; return Promise.resolve(this._text); } return bodyMixin.text.call(this); },configurable:true,writable:true});
function fetch(input,init) {
  return new Promise((resolve,reject)=>{
    const r = new Request(input,init), id = ++ticket;
    if (r.signal.aborted) return reject(r.signal.reason);
    pending.set(id,{done:v=>resolve(made(v)),fail:m=>reject(new TypeError(m))});
    r.signal.addEventListener('abort',()=>{ if (pending.delete(id)) { call('cancel',id); reject(r.signal.reason); } });
    call('fetch',{id,url:r.url,method:r.method,headers:[...r.headers],body:r._sent,credentials:r.credentials,mode:r.mode});
  });
}
class XMLHttpRequest extends EventTarget {
  constructor() { super(); this.readyState = 0; this.status = 0; this.statusText = ''; this.responseType = ''; this.responseText = ''; this.response = ''; this.responseURL = ''; this.timeout = 0; this.withCredentials = false; this.upload = new EventTarget(); this._h = new Headers(); }
  open(method,url,async = true) { this._m = String(method).toUpperCase(); this._u = new URL(String(url),document.baseURI).href; this._a = async; this._to(1); } setRequestHeader(k,v) { this._h.append(k,v); } overrideMimeType() {} getResponseHeader(k) { return this._r?.headers.get(k) ?? null; } getAllResponseHeaders() { return this._r ? [...this._r.headers].map(([k,v])=>k+': '+v).join('\r\n')+'\r\n' : ''; }
  _to(n) { this.readyState = n; fire(this,new Event('readystatechange')); } _end(type) { for (const t of [type,'loadend']) fire(this,new extra.ProgressEvent(t,{loaded:this.responseText.length,total:this.responseText.length})); }
  _got(v) { if (this._gone) return; const r = this._r = made(v); this.status = r.status; this.responseURL = v.url; const s = v.text ?? unutf8(r._body); this._to(2); this.responseText = ['','text'].includes(this.responseType) ? s : ''; try { this.response = this.responseType === 'json' ? JSON.parse(s) : this.responseType === 'arraybuffer' ? r._body.slice().buffer : this.responseType === 'blob' ? new Blob([r._body]) : this.responseType === 'document' ? new DOMParser().parseFromString(s) : s; } catch { this.response = null; } this._to(4); this._end('load'); }
  send(body) { const id = this._id = ++ticket, b = pack(body,this._h), ask = {id,url:this._u,method:this._m,headers:[...this._h],body:b,credentials:this.withCredentials ? 'include' : 'same-origin',mode:'cors'}; const fail = ()=>{ if (this._gone) return; this._to(4); this._end('error'); }; if (!this._a) { const r = call('fetchNow',ask); if (r.error) { this.readyState = 4; throw new DOMException(r.error,'NetworkError'); } this._got(r); return; } pending.set(id,{done:v=>this._got(v),fail}); call('fetch',ask); if (this.timeout) setTimeout(()=>{ if (pending.delete(id)) { call('cancel',id); this._to(4); this._end('timeout'); } },this.timeout); }
  abort() { if (pending.delete(this._id)) { call('cancel',this._id); this._gone = true; this._end('abort'); } }
}
Object.assign(XMLHttpRequest,{UNSENT:0,OPENED:1,HEADERS_RECEIVED:2,LOADING:3,DONE:4}); Object.assign(XMLHttpRequest.prototype,{UNSENT:0,OPENED:1,HEADERS_RECEIVED:2,LOADING:3,DONE:4}); handlers(XMLHttpRequest.prototype,['readystatechange','load','error','abort','timeout','loadend','loadstart','progress']);
class DOMParser { parseFromString(s,type = 'text/html') { const d = new Document(); if (/xml/.test(type)) d.append(...parse(s)); else d.append(adopt(html.parseHTML(String(s),{comments:true}).root,HTML_NS,true)); return d; } }
class XMLSerializer { serializeToString(n) { return serialize(n); } }
class Storage { constructor(kind,data) { Object.defineProperties(this,{_k:{value:kind},_m:{value:new Map(Object.entries(data ?? {}))}}); } _did() { let n = 0; for (const [k,v] of this._m) n += k.length+v.length; call('storage',[this._k,Object.fromEntries(this._m)]); return n; } get length() { return this._m.size; } key(i) { return [...this._m.keys()][i] ?? null; } getItem(k) { return this._m.get(String(k)) ?? null; }
  setItem(k,v) { k = String(k); const old = this._m.get(k); this._m.set(k,String(v)); let n = 0; for (const [a,b] of this._m) n += a.length+b.length; if (n > 2e6) { if (old === undefined) this._m.delete(k); else this._m.set(k,old); throw new DOMException('Storage is full.','QuotaExceededError'); } this._did(); } removeItem(k) { if (this._m.delete(String(k))) this._did(); } clear() { this._m.clear(); this._did(); } }
const storage = (kind,data)=>new Proxy(new Storage(kind,data),{get:(t,k)=>{ if (typeof k !== 'string' || k in t) { const v = Reflect.get(t,k,t); return typeof v === 'function' ? v.bind(t) : v; } return t._m.get(k); },set(t,k,v) { t.setItem(k,v); return true; },deleteProperty(t,k) { t.removeItem(k); return true; },has:(t,k)=>k in t || t._m.has(k),ownKeys:t=>[...t._m.keys()],getOwnPropertyDescriptor:(t,k)=>t._m.has(k) ? {value:t._m.get(k),enumerable:true,configurable:true,writable:true} : undefined});
class MessagePort extends EventTarget { postMessage(data) { const o = this._other; setTimeout(()=>{ const e = new extra.MessageEvent('message',{data}); fire(o,e); },0); } start() {} close() {} } handlers(MessagePort.prototype,['message','messageerror']);
class MessageChannel { constructor() { this.port1 = new MessagePort(); this.port2 = new MessagePort(); this.port1._other = this.port2; this.port2._other = this.port1; } }
class BroadcastChannel extends EventTarget { constructor(n) { super(); this.name = n; } postMessage() {} close() {} }
// Everything counts as on screen, so pages load all of what they would load lazily.
const watcher = (make)=>class { constructor(f) { this._f = f; this._t = new Set(); } observe(t) { this._t.add(t); setTimeout(()=>{ if (this._t.has(t)) try { this._f([make(t)],this); } catch (error) { report(error); } },10); } unobserve(t) { this._t.delete(t); } disconnect() { this._t.clear(); } takeRecords() { return []; } };
const IntersectionObserver = watcher(t=>({target:t,isIntersecting:!concealed(t),intersectionRatio:concealed(t) ? 0 : 1,boundingClientRect:t.getBoundingClientRect(),intersectionRect:t.getBoundingClientRect(),rootBounds:null,time:performance.now()}));
const ResizeObserver = watcher(t=>{ const r = t.getBoundingClientRect(), b = [{inlineSize:r.width,blockSize:r.height}]; return {target:t,contentRect:r,borderBoxSize:b,contentBoxSize:b}; });
const PerformanceObserver = class { observe() {} disconnect() {} takeRecords() { return []; } static supportedEntryTypes = []; };
const lines = new Map();
class WebSocket extends EventTarget {
  constructor(url,protocols = []) {
    super();
    let u;
    try { u = new URL(String(url),document.baseURI); } catch { throw new DOMException("'"+url+"' is not a valid address.",'SyntaxError'); }
    if (u.protocol === 'http:') u.protocol = 'ws:'; else if (u.protocol === 'https:') u.protocol = 'wss:';
    if (!/^wss?:$/.test(u.protocol) || u.hash) throw new DOMException("'"+url+"' is not a socket address.",'SyntaxError');
    if (here.protocol === 'https:' && u.protocol === 'ws:') throw new DOMException('A secure page cannot open an insecure socket.','SecurityError');
    const list = [protocols].flat().map(String);
    if (new Set(list).size !== list.length || list.some(p=>!/^[\w!#$%&'*+.^`|~-]+$/.test(p))) throw new DOMException('Those protocol names are not valid.','SyntaxError');
    Object.defineProperties(this,{_id:{value:++ticket},url:{value:u.href,enumerable:true}});
    this.readyState = 0; this.protocol = ''; this.extensions = ''; this.binaryType = 'blob'; this.bufferedAmount = 0;
    lines.set(this._id,this);
    call('ws',{id:this._id,open:u.href,protocols:list});
  }
  send(v) { if (this.readyState === 0) throw new DOMException('Still connecting.','InvalidStateError'); if (this.readyState !== 1) return; if (typeof v === 'string' || !(v instanceof Blob || v instanceof ArrayBuffer || ArrayBuffer.isView(v))) call('ws',{id:this._id,text:String(v)}); else { const b = v instanceof Blob ? v._b : bytes(v); let t = ''; for (const c of b) t += String.fromCharCode(c); call('ws',{id:this._id,b64:btoa(t)}); } }
  close(code,reason = '') { if (code !== undefined && code !== 1000 && !(code >= 3000 && code <= 4999)) throw new DOMException('That close code is not allowed.','InvalidAccessError'); if (this.readyState > 1) return; this.readyState = 2; call('ws',{id:this._id,close:code ?? 1000,reason:String(reason).slice(0,120)}); }
  _got(v) {
    if (v.kind === 'open') { if (this.readyState) return; this.readyState = 1; this.protocol = v.protocol; fire(this,new Event('open')); }
    else if (v.kind === 'message') { if (this.readyState !== 1) return; const data = v.text ?? (this.binaryType === 'arraybuffer' ? fromB64(v.b64).buffer : new Blob([fromB64(v.b64)])); fire(this,new extra.MessageEvent('message',{data,origin:new URL(this.url).origin})); }
    else { this.readyState = 3; lines.delete(this._id); if (!v.clean) fire(this,new Event('error')); fire(this,new extra.CloseEvent('close',{code:v.code,reason:v.reason,wasClean:v.clean})); }
  }
}
class EventSource extends EventTarget {
  constructor(url,o = {}) { super(); Object.defineProperties(this,{_id:{value:++ticket},url:{value:new URL(String(url),document.baseURI).href,enumerable:true}}); this.withCredentials = !!o.withCredentials; this.readyState = 0; this._wait = 3000; this._last = ''; lines.set(this._id,this); this._go(); }
  _go() { this._b = ''; this._n = {data:[],type:''}; call('events',{id:this._id,open:this.url,last:this._last,credentials:this.withCredentials}); }
  close() { this.readyState = 2; lines.delete(this._id); call('events',{id:this._id,close:true}); }
  _got(v) {
    if (this.readyState === 2) return;
    if (v.kind === 'open') { this.readyState = 1; fire(this,new Event('open')); return; }
    if (v.kind === 'end') { fire(this,Object.assign(new Event('error'))); if (v.fatal) { this.readyState = 2; lines.delete(this._id); return; } this.readyState = 0; setTimeout(()=>{ if (this.readyState === 0) this._go(); },this._wait); return; }
    this._b += v.text;
    const rows = this._b.split(/\r\n|\n|\r(?!$)/);
    this._b = rows.pop();
    for (const row of rows) {
      if (!row) { const n = this._n; this._n = {data:[],type:''}; if (n.data.length) fire(this,new extra.MessageEvent(n.type || 'message',{data:n.data.join('\n'),lastEventId:this._last,origin:new URL(this.url).origin})); continue; }
      const at = row.indexOf(':'), k = at < 0 ? row : row.slice(0,at), value = at < 0 ? '' : row.slice(at+1).replace(/^ /,'');
      if (k === 'data') this._n.data.push(value); else if (k === 'event') this._n.type = value; else if (k === 'id') this._last = value; else if (k === 'retry' && /^\d+$/.test(value)) this._wait = Math.max(500,+value);
    }
  }
}
for (const C of [WebSocket,EventSource]) { const names = {CONNECTING:0,OPEN:1,CLOSING:2,CLOSED:3}; Object.assign(C,names); Object.assign(C.prototype,names); handlers(C.prototype,['open','message','error','close']); }
const clone = (v,seen = new Map())=>{ if (typeof v === 'function' || typeof v === 'symbol') throw new DOMException('That value could not be cloned.','DataCloneError'); if (typeof v !== 'object' || v === null) return v; if (seen.has(v)) return seen.get(v); if (v instanceof Date) return new Date(+v); if (v instanceof RegExp) return new RegExp(v); if (v instanceof ArrayBuffer) return v.slice(); if (ArrayBuffer.isView(v)) return v.slice?.() ?? v; if (v instanceof Error) return Object.assign(new v.constructor(v.message),{stack:v.stack}); const o = Array.isArray(v) ? [] : v instanceof Map ? new Map() : v instanceof Set ? new Set() : {}; seen.set(v,o); if (v instanceof Map) for (const [a,b] of v) o.set(clone(a,seen),clone(b,seen)); else if (v instanceof Set) for (const a of v) o.add(clone(a,seen)); else for (const k of Object.keys(v)) o[k] = clone(v[k],seen); return o; };

// Number and date formats come from the host, which has the locale data.
const intl = (kind,make)=>class { constructor(l,o = {}) { this._l = Array.isArray(l) ? l[0] : l; this._o = o ?? {}; } _(method,...a) { return call('intl',[kind,this._l,this._o,method,a.map(v=>v instanceof Date ? {date:+v} : typeof v === 'bigint' ? Number(v) : v)]); } resolvedOptions() { return this._('resolvedOptions'); } format(...a) { return this._('format',...a); } formatToParts(...a) { return this._('formatToParts',...a); } static supportedLocalesOf(l) { return [l].flat(); } };
const bound = C=>class extends C { constructor(...a) { super(...a); this.format = C.prototype.format.bind(this); } };
const native = globalThis.Intl;
const Intl = native ?? {NumberFormat:bound(intl('NumberFormat')),DateTimeFormat:bound(class extends intl('DateTimeFormat') { format(d) { return super.format(d === undefined ? new Date() : d instanceof Date ? d : new Date(d)); } formatToParts(d = new Date()) { return super.formatToParts(d instanceof Date ? d : new Date(d)); } }),RelativeTimeFormat:intl('RelativeTimeFormat'),ListFormat:intl('ListFormat'),PluralRules:class extends intl('PluralRules') { select(n) { return this._('select',n); } },Collator:class extends intl('Collator') { constructor(...a) { super(...a); this.compare = (x,y)=>this._('compare',x,y); } },DisplayNames:class extends intl('DisplayNames') { of(c) { return this._('of',c); } },Locale:class { constructor(t) { this.baseName = t; this.language = String(t).split('-')[0]; } toString() { return this.baseName; } },getCanonicalLocales:l=>[l].flat().filter(Boolean),supportedValuesOf:()=>[]};
if (!native) {
Number.prototype.toLocaleString = function(l,o) { return new Intl.NumberFormat(l,o).format(+this); };
for (const [name,plain] of [['toLocaleString',{dateStyle:undefined,year:'numeric',month:'numeric',day:'numeric',hour:'numeric',minute:'numeric',second:'numeric'}],['toLocaleDateString',{year:'numeric',month:'numeric',day:'numeric'}],['toLocaleTimeString',{hour:'numeric',minute:'numeric',second:'numeric'}]]) Date.prototype[name] = function(l,o) { return new Intl.DateTimeFormat(l,o && ['dateStyle','timeStyle','weekday','year','month','day','hour','minute','second'].some(k=>o[k] !== undefined) ? o : {...plain,...o}).format(this); };
String.prototype.localeCompare = function(b,l,o) { const a = String(this); b = String(b); if (!l && !o && /^[\x20-\x7e]*$/.test(a+b)) { const x = a.toLowerCase(), y = b.toLowerCase(); return x < y ? -1 : x > y ? 1 : a === b ? 0 : a > b ? -1 : 1; } return new Intl.Collator(l,o).compare(a,b); };
}

const console = Object.fromEntries(['log','info','warn','error','debug','trace','dir','table','group','groupCollapsed','groupEnd','time','timeEnd','timeLog','count','clear','assert'].map(level=>[level,(...a)=>{ if (['log','info','warn','error','debug'].includes(level)) call('log',[level,a.map(v=>{ try { return typeof v === 'string' ? v : v instanceof Error ? v.name+': '+v.message : v instanceof Node ? serialize(v).slice(0,200) : JSON.stringify(v) ?? String(v); } catch { return String(v); } }).join(' ').slice(0,2000)]); }]));

// ---- where the page is -------------------------------------------------------------

let state = null;
class Location { get ancestorOrigins() { return []; } assign(u) { go(u); } replace(u) { go(u,true); } reload() { call('go',{url:here.href,replace:true}); } toString() { return here.href; } get origin() { return here.origin; } }
let here = new URL(boot.url);
function go(u,replace) {
  const next = new URL(String(u),document.baseURI);
  if (next.protocol === 'javascript:') return;
  if (next.href.split('#')[0] === here.href.split('#')[0] && next.hash) { const old = here.href; here = next; call('here',{url:next.href,replace:!!replace,jump:true}); if (old !== next.href) setTimeout(()=>fire(globalThis,new extra.HashChangeEvent('hashchange',{oldURL:old,newURL:next.href})),0); return; }
  call('go',{url:next.href,replace:!!replace});
}
for (const k of ['href','protocol','host','hostname','port','pathname','search','hash']) Object.defineProperty(Location.prototype,k,{enumerable:true,get() { return here[k]; },set(v) { if (k === 'href') go(v); else { const u = new URL(here.href); u[k] = v; go(k === 'hash' && !String(v).replace('#','') ? u.href+'#' : u.href); } }});
location = new Location();
const step = replace=>(s,_,url)=>{ const next = url === undefined || url === null ? here : new URL(String(url),document.baseURI); if (next.origin !== here.origin) throw new DOMException('A page can only rewrite addresses on its own site.','SecurityError'); state = clone(s); here = next; if (!replace) history.length++; call('here',{url:next.href,replace,state:JSON.stringify(s ?? null)}); };
const history = {length:1,scrollRestoration:'auto',get state() { return state; },pushState:step(false),replaceState:step(true),back() { call('move',-1); },forward() { call('move',1); },go(n) { if (n) call('move',n); else location.reload(); }};

const document = new Document();
const media = q=>{ const env = {...viewport,dark:false}, m = Object.assign(new EventTarget(),{media:q,matches:css.mediaMatches(q,env),onchange:null,addListener() {},removeListener() {}}); return m; };
const DISPLAY = {span:'inline',a:'inline',b:'inline',i:'inline',em:'inline',strong:'inline',img:'inline',button:'inline-block',input:'inline-block',select:'inline-block',textarea:'inline-block',label:'inline',code:'inline',small:'inline',li:'list-item',table:'table',tr:'table-row',td:'table-cell',th:'table-cell',script:'none',style:'none',head:'none',template:'none'};
// The browser sends the few rules that decide whether something shows. Scripts ask
// about that far more than about anything else.
let shows = [];
function setShows(list) { shows = list.map(([selector,values])=>{ try { return {s:css.compileSelector(selector),values}; } catch { return {}; } }).filter(r=>r.s && !r.s.pseudo); }
setShows(boot.shows ?? []);
function shown(el,k) {
  let best, rank = -1;
  for (const {s,values} of shows) { const v = values[k]; if (v === undefined) continue; const score = s.spec+(/!/.test(v) ? 1e12 : 0); if (score >= rank && css.matches(el,s)) { best = v; rank = score; } }
  return best?.replace(/\s*!.*/,'');
}
class Computed extends CSSStyleDeclaration { getPropertyValue(k) { k = dash(k); const own = super.getPropertyValue(k); if (own) return own; const rule = k === 'display' || k === 'visibility' || k === 'opacity' || k === 'position' ? shown(this._el,k) : undefined; if (rule) return rule; if (k === 'display') return this._el._attributes.hidden !== undefined ? 'none' : DISPLAY[this._el._tag] ?? 'block'; return {visibility:'visible',opacity:'1',position:'static',float:'none','font-size':'16px','line-height':'16px',width:this._el.clientWidth+'px',height:this._el.clientHeight+'px',overflow:'visible','z-index':'auto',transform:'none',color:'rgb(0, 0, 0)','background-color':'rgba(0, 0, 0, 0)','transition-duration':'0s','animation-duration':'0s','animation-name':'none',direction:'ltr'}[k] ?? (/^(margin|padding|border.*width|top|left|right|bottom)/.test(k) ? '0px' : ''); } }
const navigator = {userAgent:boot.agent,appName:'Netscape',appVersion:'5.0',product:'Gecko',platform:'Linux',vendor:'',language:'en-US',languages:['en-US','en'],onLine:true,cookieEnabled:true,hardwareConcurrency:1,maxTouchPoints:0,doNotTrack:'1',webdriver:false,plugins:[],mimeTypes:[],sendBeacon:()=>true,clipboard:{writeText:()=>Promise.reject(new DOMException('Not allowed','NotAllowedError')),readText:()=>Promise.reject(new DOMException('Not allowed','NotAllowedError'))},permissions:{query:()=>Promise.resolve({state:'denied',addEventListener() {}})},javaEnabled:()=>false,vibrate:()=>false};
const define2 = (o,k,v)=>Object.defineProperty(o,k,{value:v,writable:true,configurable:true});
const modern = {...classes,window:globalThis,self:globalThis,top:globalThis,parent:globalThis,frames:globalThis,document,navigator,history,console,performance,customElements,setTimeout,setInterval,clearTimeout,clearInterval:clearTimeout,requestAnimationFrame:f=>frame(()=>f(performance.now())),cancelAnimationFrame:clearTimeout,requestIdleCallback:f=>setTimeout(()=>f({didTimeout:false,timeRemaining:()=>10}),1),cancelIdleCallback:clearTimeout,setImmediate:f=>setTimeout(f,0),queueMicrotask,
  URL,URLSearchParams,TextEncoder,TextDecoder,btoa,atob,AbortController,AbortSignal,Blob,File,FormData,Headers,Request,Response,fetch,XMLHttpRequest,DOMParser,XMLSerializer,Storage,MessageChannel,MessagePort,BroadcastChannel,IntersectionObserver,ResizeObserver,PerformanceObserver,WebSocket,EventSource,createImageBitmap,Range,CSSStyleSheet,HTMLOptionsCollection:NodeList,Window:EventTarget,Location,Intl,structuredClone:v=>clone(v),
  NodeFilter:{FILTER_ACCEPT:1,FILTER_REJECT:2,FILTER_SKIP:3,SHOW_ALL:0xffffffff,SHOW_ELEMENT:1,SHOW_TEXT:4,SHOW_COMMENT:128},CSS:{supports:()=>true,escape:s=>String(s).replace(/[^\w\u0080-\uffff-]/g,c=>'\\'+c).replace(/^(-?)(\d)/,(_,a,d)=>a+'\\3'+d+' ')},
  XPathEvaluator:class { createExpression(p) { return document.createExpression(p); } evaluate(p,r) { return document.evaluate(p,r); } },XPathResult:{ANY_TYPE:0,UNORDERED_NODE_ITERATOR_TYPE:4,ORDERED_NODE_ITERATOR_TYPE:5,ORDERED_NODE_SNAPSHOT_TYPE:7,FIRST_ORDERED_NODE_TYPE:9},
  matchMedia:media,getComputedStyle:el=>styled(el,new Computed()),getSelection:()=>selection,scrollTo() {},scroll() {},scrollBy() {},alert(m) { call('say',String(m ?? '')); },confirm(m) { call('say',String(m ?? '')); return true; },prompt() { return null; },open(u) { if (u) call('go',{url:new URL(String(u),document.baseURI).href,tab:true}); return null; },close() {},print() {},focus() {},blur() {},stop() {},postMessage(data) { setTimeout(()=>fire(globalThis,new extra.MessageEvent('message',{data,origin:here.origin,source:globalThis})),0); },reportError:report,
  innerWidth:viewport.width,innerHeight:viewport.height,outerWidth:viewport.width,outerHeight:viewport.height,devicePixelRatio:1,scrollX:0,scrollY:0,pageXOffset:0,pageYOffset:0,screenX:0,screenY:0,screen:{width:viewport.width,height:viewport.height,availWidth:viewport.width,availHeight:viewport.height,colorDepth:24,pixelDepth:24,orientation:{type:'landscape-primary',angle:0,addEventListener() {}}},name:'',status:'',closed:false,opener:null,length:0,origin:here.origin,isSecureContext:here.protocol === 'https:',crossOriginIsolated:false,
  crypto:{getRandomValues(a) { bytes(a).set(call('random',a.byteLength)); return a; },randomUUID:()=>{ const b = call('random',16); b[6] = b[6]&15|64; b[8] = b[8]&63|128; const h = b.map(x=>x.toString(16).padStart(2,'0')).join(''); return h.replace(/^(.{8})(.{4})(.{4})(.{4})/,'$1-$2-$3-$4-'); },subtle:undefined},
  Image:function(w,h) { const i = create('img'); if (w !== undefined) i.setAttribute('width',w); if (h !== undefined) i.setAttribute('height',h); return i; },Option:function(t = '',v,d,s) { const o = create('option'); o.textContent = t; if (v !== undefined) o.value = v; if (d) o.setAttribute('selected',''); if (s) o.selected = true; return o; },Audio:function(src) { const a = create('audio'); if (src) a.src = src; return a; },
};
for (const k in modern) define2(globalThis,k,modern[k]);
for (const k in listening) define2(globalThis,k,listening[k]);
handlers(globalThis,[...TYPES,'hashchange','popstate','message','unhandledrejection','beforeunload','unload','pagehide','pageshow','storage','online','offline']);
Object.defineProperty(globalThis,'location',{configurable:false,enumerable:true,get:()=>location,set(v) { location.href = v; }});
// Opaque pages have nowhere to keep things.
const box = {local:storage('local',boot.local),session:storage('session',boot.session)};
Object.defineProperty(globalThis,'localStorage',{configurable:true,get:()=>box.local}); Object.defineProperty(globalThis,'sessionStorage',{configurable:true,get:()=>box.session});

// ---- user actions ------------------------------------------------------------------

function press(el,init = {}) {
  if (el.disabled) return false;
  const at = {bubbles:true,cancelable:true,composed:true,view:globalThis,detail:1,...init};
  // A box changes before its click handlers run and goes back if they object.
  const box = el._tag === 'input' && (el.type === 'checkbox' || el.type === 'radio'), was = box && el.checked;
  // Frameworks watch an element's own properties, so changes made by a person go
  // in underneath, the way a real browser makes them.
  const set = v=>natural.checked.call(el,v);
  if (box) set(el.type === 'radio' ? true : !was);
  const ok = fire(el,new MouseEvent('click',at));
  if (box) {
    if (!ok) set(was);
    else if (el.checked !== was) { fire(el,new Event('input',{bubbles:true})); fire(el,new Event('change',{bubbles:true})); }
    return false;
  }
  if (!ok) return false;
  for (let n = el; n?.nodeType === 1; n = n._parent) {
    if (n._tag === 'a' && n._attributes.href !== undefined) { if (el !== n || !init.host) { if (init.host) return 'link:'+n._id; go(n.href); } else return 'link:'+n._id; return false; }
    if (n._tag === 'button' || n._tag === 'input') { const form = formOf(n); if (form && n.type === 'submit' || n.type === 'image') form?.requestSubmit(n); else if (form && n.type === 'reset') form.reset(); return false; }
    if (n._tag === 'summary' && n._parent?._tag === 'details') { n._parent.open = !n._parent.open; fire(n._parent,new Event('toggle')); return false; }
    if (n._tag === 'label') { const c = n.control; if (c && c !== el && !c.contains(el)) { c.focus(); if (/^(checkbox|radio)$/.test(c.type)) press(c); } return false; }
  }
  return false;
}
const byId = id=>{ let hit; each(document,n=>{ if (n._id === id) hit = n; }); return hit; };
let typed = 0;
const natural = {checked:Object.getOwnPropertyDescriptor(classes.HTMLInputElement.prototype,'checked').set,value:Object.getOwnPropertyDescriptor(classes.HTMLInputElement.prototype,'value').set,area:Object.getOwnPropertyDescriptor(classes.HTMLTextAreaElement.prototype,'value').set};
const turns = {
  timer(id) { const t = timers.get(id); if (!t) return; if (t.repeat) call('timer',[id,t.ms]); else timers.delete(id); try { if (typeof t.fn === 'function') t.fn.apply(globalThis,t.args); else (0,eval)(String(t.fn)); } catch (error) { report(error); } },
  fetched({id,error,...r}) { const p = pending.get(id); pending.delete(id); if (error) p?.fail(error); else p?.done(r); },
  line({id,...v}) { lines.get(id)?._got(v); },
  imaged({id,error,width,height,url}) { const i = loads.get(id); loads.delete(id); if (!i) return; i._loading = false; if (error) { fire(i,new Event('error')); return; } i._bitmap = {width,height,url}; fire(i,new Event('load')); },
  drawn() { const d = drawing; drawing = []; return d; },
  hold({id,key,code,which,up,...held}) { const el = (id && byId(id)) || document.activeElement || document.body, o = {bubbles:true,cancelable:true,composed:true,view:globalThis,key,code,keyCode:which,which,...held}; fire(el,new KeyboardEvent(up ? 'keyup' : 'keydown',o)); if (!up && key.length === 1) fire(el,new KeyboardEvent('keypress',{...o,charCode:key.charCodeAt(0),keyCode:key.charCodeAt(0),which:key.charCodeAt(0)})); },
  click({id,fx,fy}) { const el = byId(id); if (!el) return 'gone'; const at = {bubbles:true,cancelable:true,composed:true,view:globalThis,detail:1}; if (fx !== undefined) { const r = el.getBoundingClientRect(), x = Math.round(fx*r.width), y = Math.round(fy*r.height); Object.assign(at,{clientX:x,clientY:y,pageX:x,pageY:y,offsetX:x,offsetY:y,screenX:x,screenY:y}); } fire(el,new PointerEvent('pointermove',at)); fire(el,new MouseEvent('mousemove',at)); at.buttons = 1; fire(el,new PointerEvent('pointerdown',at)); fire(el,new MouseEvent('mousedown',at)); at.buttons = 0; if (el.focus && el.tabIndex >= 0) el.focus(); fire(el,new PointerEvent('pointerup',at)); fire(el,new MouseEvent('mouseup',at)); const {buttons,...spot} = at; return press(el,{...spot,host:true}) || 'done'; },
  input({id,value,index,commit,n}) {
    typed = n;
    touch();
    const el = byId(id);
    if (!el) return;
    if (index !== undefined) { el.selectedIndex = index; }
    else {
      const old = el.value;
      if (value !== old) { el.focus(); (el._tag === 'textarea' ? natural.area : natural.value).call(el,value); fire(el,new InputEvent('input',{bubbles:true,composed:true,data:value,inputType:'insertText'})); el._edited = true; }
    }
    if (index !== undefined) fire(el,new Event('input',{bubbles:true}));
    if (index !== undefined || (commit && el._edited)) { el._edited = false; fire(el,new Event('change',{bubbles:true})); }
    if (commit === 'blur') el.blur();
  },
  key({id,key,code}) {
    const el = (id && byId(id)) || document.activeElement || document.body, number = {Enter:13,Escape:27}[key] ?? 0, o = {bubbles:true,cancelable:true,composed:true,key,code:code ?? key,keyCode:number,which:number};
    let ok = fire(el,new KeyboardEvent('keydown',o));
    if (ok && key === 'Enter') ok = fire(el,new KeyboardEvent('keypress',{...o,charCode:13}));
    // Enter in a field sends its form, by way of the first submit button.
    if (ok && key === 'Enter' && el._tag === 'input' && el.isConnected) { const form = formOf(el), by = form?.elements.find(n=>n.type === 'submit' || n.type === 'image'); if (form) { if (by) press(by); else form.requestSubmit(); } }
    fire(el,new KeyboardEvent('keyup',o));
  },
  submit({id}) { const n = byId(id); if (n) press(n); },
  pop({url,state:s}) { here = new URL(url); try { state = JSON.parse(s ?? 'null'); } catch { state = null; } fire(globalThis,new extra.PopStateEvent('popstate',{state})); fire(globalThis,new extra.HashChangeEvent('hashchange')); },
  shows(v) { setShows(v); },
  size(v) { viewport = v; globalThis.innerWidth = v.width; globalThis.innerHeight = v.height; fire(globalThis,new Event('resize')); },
  // The page's life, driven by the worker so scripts run in order.
  open({source}) {
    const tree = html.parseHTML(source,{comments:true});
    document.append(adopt(tree.root));
    serial = Math.max(serial,1);
    if (custom.size) each(document,upgrade);
  },
  next() {
    while (scripts.length) {
      const n = scripts.shift(), type = (n._attributes.type ?? '').trim().toLowerCase();
      if (type && !/^(module|importmap|(text|application)\/(x-)?(java|ecma)script)$/.test(type) || (n._attributes.nomodule !== undefined)) continue;
      const src = n._attributes.src;
      let url;
      try { url = src === undefined ? undefined : new URL(src,document.baseURI).href; } catch { continue; }
      return {id:n._id,kind:type === 'module' || type === 'importmap' ? type : 'classic',url,code:src === undefined ? text(n) : undefined,nonce:n._attributes.nonce,defer:n._attributes.defer !== undefined || type === 'module',late:document._ready !== undefined && document._ready !== 'loading',base:document.baseURI};
    }
    return null;
  },
  begin(id) { document._script = id ? byId(id) : null; },
  end({id,ok}) { const n = byId(id); document._script = null; if (n && (n._attributes.src !== undefined)) fire(n,new Event(ok ? 'load' : 'error')); },
  phase(name) {
    document._ready = name;
    fire(document,new Event('readystatechange'));
    if (name === 'interactive') fire(document,new Event('DOMContentLoaded',{bubbles:true}));
    else if (name === 'complete') { for (const i of document.images) if (i._attributes.src) fire(i,new Event('load')); const e = new Event('load'); fire(globalThis,e); fire(globalThis,new extra.PageTransitionEvent('pageshow')); }
  },
  failed(message) { report(message); },
  snapshot() {
    if (!dirty) return null;
    dirty = false;
    let count = 0;
    // Shadow trees are flattened into the page: light children take their slots,
    // and every element says whose styles it answers to.
    const scoped = new Map();
    const scopeOf = root=>{
      const texts = [];
      descend(root,n=>{ if (n._tag === 'style') texts.push(n._sheetText ?? text(n)); });
      for (const s of root._sheets ?? []) texts.push(s.cssRules.map(r=>r.cssText).join('\n'));
      const all = texts.join('\n');
      if (!scoped.has(all)) scoped.set(all,scoped.size+1);
      return scoped.get(all);
    };
    const show = (n,scope,ctx)=>{
      if (n.nodeType === 3) return n.data;
      if (n.nodeType !== 1 || ++count > 60000 || n._tag === 'script' || n._tag === 'template' || n._tag === 'noscript' || (scope && n._tag === 'style')) return null;
      const out = {i:n._id,t:n._tag.toLowerCase(),a:n._attributes}, kids = [];
      if (scope) out.h = scope;
      if (n._shadow) { out.H = scopeOf(n._shadow); expand(n._shadow,out.H,{host:n,scope,up:ctx},kids); }
      else expand(n,scope,ctx,kids);
      if (n._sheetText !== undefined) kids.push(n._sheetText);
      if (kids.length) out.c = kids;
      if (n._on) for (const k of CLICKS) if (n._on.get(k)?.length) { out.k = 1; break; }
      if (n._value !== undefined) out.v = n._value;
      if (n._checked !== undefined) out.x = n._checked;
      if (n._tag === 'select') out.s = n.selectedIndex;
      if (n._context) canvases.push(n._id);
      return out;
    };
    const canvases = [];
    const expand = (from,scope,ctx,into)=>{
      for (let c = from._first; c; c = c._next) {
        if (c._tag === 'slot' && ctx) {
          const name = c._attributes.name ?? '', given = [...ctx.host._all()].filter(x=>slotOf(x) === name && x.nodeType !== 8 && (x.nodeType !== 3 || /\S/.test(x.data)));
          if (given.length) for (const g of given) { const v = show(g,ctx.scope,ctx.up); if (v !== null) into.push(v); }
          else expand(c,scope,ctx,into);
          continue;
        }
        const v = show(c,scope,ctx);
        if (v !== null) into.push(v);
      }
    };
    const tree = document.documentElement ? show(document.documentElement) : null, sheets = (document._adopted ?? []).map(s=>s.cssRules.map(r=>r.cssText).join('\n'));
    for (const [text,scope] of scoped) if (text) sheets.push({text,scope});
    return {tree,typed,canvases:canvasUsed ? canvases : undefined,title:document.title,focus:document._active?.isConnected ? document._active._id : undefined,sheets};
  },
};
connect(document);
return (name,value)=>{ const out = turns[name](JSON.parse(value)); return out === undefined ? undefined : JSON.stringify(out); };
})
