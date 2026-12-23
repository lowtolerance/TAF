import {literal} from './literal.js';

const clean = value => literal(String(value)).replace(/[\p{Bidi_Control}\p{Zl}\p{Zp}]/gu,'?');

// Read on demand, in layout order and in the active modal scope only. Never
// copy a widget's state, frame, key handler, raw ID or password to the reader.
export function describeView(nodes,modal,active) {
  const result = [];
  for (const node of nodes) {
    if (node.scope!==modal) continue;
    const {props,type,state} = node;
    const a = node.restArea ?? node.area;
    if (a.left>=a.right || a.top>=a.bottom) continue;
    const description = type==='surface' ? props.describe?.() : undefined;
    if (description!==undefined && typeof description!=='string') throw TypeError('Expected surface description');
    const name = description ?? props.accessibleLabel ?? node.label ?? node.text ?? props.title ?? '';
    if (!name && !node.widget && !node.stop) continue;
    const item = {role:type,label:clean(name),focused:active===node,disabled:node.disabled,
      actions:[]};
    if (type==='input' || type==='editor') {
      if (props.password) item.masked = true;
      else item.value = clean(state.value);
    } else if (type==='checkbox') item.checked = !!state.checked;
    else if (type==='progress') item.value = Math.round(100*Math.min(1,Math.max(0,props.value)))+'%';
    else if (node.items) item.value = node.items[state.sel]?.text ?? '';
    else if (type==='table' && state.sel>=0) {
      const row = props.rows[state.sel];
      item.value = node.columns.map(({key,label})=>label+' '+(Object.hasOwn(row,key)?row[key]??'':'')).join(', ');
    } else if (type==='formError') {
      const key = props.name ?? node.form.errors.keys().next().value;
      const error = node.form.errors.get(key);
      if (!error) continue;
      item.value = error;
    }
    if (item.value!==undefined) item.value = clean(item.value);
    if (node.stop) {
      if (type==='checkbox') item.actions.push('toggle');
      else if ((type==='input' || type==='editor') && !props.readOnly) item.actions.push('edit');
      else if (node.items || type==='table') item.actions.push('select','activate');
      else if (type==='button') item.actions.push('activate');
    }
    result.push(item);
  }
  return result;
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
