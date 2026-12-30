import {literal} from './literal.js';

const clean = value => literal(String(value)).replace(/[\p{Bidi_Control}\p{Zl}\p{Zp}]/gu,'?');

const maxItems = 256;
const maxText = 8192;
const live = role => role==='status' || role==='formError';
const clip = (text,limit) => text.length<=limit ? text :
  text.slice(0,limit-1).replace(/[\ud800-\udbff]$/,'')+'…';
// A multi-line paragraph occupies one semantic line. Preserve word boundaries
// and never forward an application-supplied terminal control sequence.
const brief = (value,limit=512) => clean(clip(String(value),limit).replace(/\r?\n/g,' '));

function languageOf(node) {
  for (let current=node; current; current=current.parent) {
    const tag = current.props.language;
    if (typeof tag!=='string' || !tag || tag.length>64) continue;
    try { return Intl.getCanonicalLocales(tag)[0]; }
    catch { /* Inherit the nearest valid language. */ }
  }
}

function groupOf(node) {
  for (let p=node.parent; p && p.scope===node.scope && p!==node.scope; p=p.parent) {
    const name = p.props.accessibleLabel ?? p.props.title;
    if (name && !p.props.decorative) return brief(name,128);
  }
}

// A direct describe() is a host read. Automatic snapshots exclude editor
// values, bound each field and retain the active stop even on a long screen.
export function describeView(nodes,modal,active,snapshot=false) {
  const result = [];
  const format = snapshot ? brief : clean;
  let order = 0, messages = 0;
  for (const node of nodes) {
    if (node.scope!==modal || node.tint) continue;
    const {props,type,state} = node;
    const a = node.restArea ?? node.area;
    if (a.left>=a.right || a.top>=a.bottom) continue;
    if (props.decorative && !node.stop && !node.interactive && node!==modal) continue;
    if (node.stop) order++;
    const full = snapshot && result.length>=maxItems;
    if (full && node!==active && (!live(type) || messages>=16)) continue;
    const description = type==='surface' ? props.describe?.() : undefined;
    if (description!==undefined && typeof description!=='string') throw TypeError('Expected surface description');
    const name = description ?? props.accessibleLabel ?? node.label ?? node.text ?? props.title ??
      (snapshot ? node.placeholder : undefined) ?? '';
    if (!name && !node.widget && !node.stop && !props.accessibleDescription && !(snapshot && node===modal)) continue;
    const item = {role:type,label:format(name),focused:active===node,disabled:node.disabled,actions:[]};
    if (props.accessibleDescription) item.description = format(props.accessibleDescription);
    const language = languageOf(node);
    if (language) item.language = language;
    if (modal===node) item.modal = true;
    if (props.required) item.required = true;
    if (type!=='formError' && props.name && node.form?.errors.has(props.name)) item.invalid = true;
    if (type==='input' || type==='editor') {
      if (props.password) item.masked = true;
      else if (!snapshot) item.value = state.value;
    } else if (type==='checkbox') item.checked = !!state.checked;
    else if (type==='progress') item.value = Math.round(100*Math.min(1,Math.max(0,props.value)))+'%';
    else if (node.items) item.value = node.items[state.sel]?.text ?? '';
    else if (type==='table' && state.sel>=0) {
      const row = props.rows[state.sel];
      let value = '';
      for (const {key,label} of node.columns) {
        const cell = Object.hasOwn(row,key) ? row[key] ?? '' : '';
        value += (value ? ', ' : '') + format(label) + ' ' + format(cell);
        if (snapshot && value.length>512) break;
      }
      item.value = value;
    } else if (type==='formError') {
      const key = props.name ?? node.form.errors.keys().next().value;
      const error = node.form.errors.get(key);
      if (!error) continue;
      if (snapshot && !item.label) item.label = brief(node.form.fields.get(key)?.props.accessibleLabel ?? '');
      item.value = error;
    }
    if (item.value!==undefined) item.value = format(item.value);
    if (node.stop) {
      item.focusOrder = order;
      const group = groupOf(node);
      if (group) item.group = group;
      if (type==='checkbox') item.actions.push('toggle');
      else if ((type==='input' || type==='editor') && !props.readOnly) item.actions.push('edit');
      else if (node.items || type==='table') item.actions.push('select','activate');
      else if (type==='button') item.actions.push('activate');
    }
    if (snapshot) {
      if (full) {
        const index = result.findLastIndex(entry=>!entry.focused && !live(entry.role));
        if (index<0 && !item.focused) continue;
        result.splice(index,1);
      }
      if (live(type)) messages++;
      Object.freeze(item.actions);
      Object.freeze(item);
    }
    result.push(item);
  }
  return snapshot ? Object.freeze(result) : result;
}

export function renderPlain(items) {
  return items.map(item=>[item.focused && '>',item.role,item.label,!item.masked && item.value,
    item.masked && 'protected',item.checked!==undefined && (item.checked?'checked':'unchecked'),
    item.disabled && 'disabled'].filter(Boolean).map(clean).join(' ')).join('\n');
}

// The host polls at its own cadence. Coalesce rapid status changes without
// retaining an event queue, timers, past screens or values from input fields.
export function createAnnouncer({now=()=>performance.now(),intervalMs=500}={}) {
  if (!Number.isSafeInteger(intervalMs) || intervalMs<1) throw RangeError('Invalid interval');
  let prior = '', next = -Infinity;
  return items=>{
    const time = now();
    if (time<next) return '';
    const message = renderPlain(items.filter(item=>['status','formError'].includes(item.role)));
    if (prior===message) return '';
    prior = message;
    next = time+intervalMs;
    return message;
  };
}

// Produce plain text for a review pane and a short delta for a live region.
// Retain only the previous focus and live messages, never an entire screen.
export function createReader({translate}={}) {
  let lastFocus = '', lastDialog = '', lastLive = new Set();
  return items => {
    const lines = [], errors = [], status = [], current = new Set();
    let focus = '', focusedLine = '', speech = '', dialog = '';
    for (const item of items.slice(0,maxItems)) {
      const word = token => brief(translate?.(token,item.language) ??
        (token==='formError' ? 'error' : token),64);
      const {role,masked,checked} = item;
      const kind = item.modal ? 'dialog' : ['column','row','stack','container','layer'].includes(role) ? 'group' : role;
      const value = !masked && role!=='input' && role!=='editor' ? item.value : undefined;
      const words = [word(kind),item.label && brief(item.label),value && brief(value),
        masked && word('protected'), checked!==undefined && word(checked?'checked':'unchecked'),
        item.required && word('required'),item.invalid && word('invalid'),item.disabled && word('disabled')];
      const identity = clip(words.filter(Boolean).join(' '),512);
      const summary = item.description ? clip(identity+' '+brief(item.description),512) : identity;
      const actions = (item.actions ?? []).slice(0,4).map(word).join(', ');
      const line = clip(actions ? summary+' · '+actions : summary,512);
      if (item.modal) dialog = summary;
      if (item.focused) {
        focusedLine = '> '+line;
        // Keep a changing hint (such as elapsed time) in the transcript
        // without announcing it on every tick while focus stays put.
        const group = item.group && brief(item.group,128);
        speech = summary+(group ? ', '+group : '');
        focus = JSON.stringify([item.focusOrder,item.language,group,identity]);
      }
      if (live(role) && (item.label || value || item.description) && !current.has(summary)) {
        current.add(summary);
        if (!lastLive.has(summary)) (role==='formError' ? errors : status).push(summary);
      }
      lines.push(item.focused ? focusedLine : line);
    }
    const changes = [dialog!==lastDialog && dialog,focus!==lastFocus && speech,...errors,...status];
    const announcement = clip(changes.filter(Boolean).map(message=>clip(message,160)).join('. '),512);
    lastFocus = focus;
    lastDialog = dialog;
    lastLive = current;
    let text = lines.join('\n');
    if (text.length>maxText) {
      text = clip(text,maxText);
      if (focusedLine && !text.includes(focusedLine))
        text = clip(text,maxText-focusedLine.length-1)+'\n'+focusedLine;
    }
    return {text,announcement};
  };
}
