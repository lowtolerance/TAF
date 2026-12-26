import { initWidget } from './widgets.js';

const fields = new Set(['input','editor','checkbox','list','menu','tabs','table']);

function fieldValue(node) {
  if (node.type === 'checkbox') return node.state.checked;
  if (node.type === 'input' || node.type === 'editor') return node.state.value;
  return node.state.sel;
}

// Build a fresh registry in display order. Only named controls participate.
// Error messages survive a redraw when the same field and value are present.
export function bindForm(node, previous) {
  const {type, props:p} = node;
  const parent = node.scope === node ? undefined : node.parent?.form;
  if (type === 'form') {
    if (parent) throw new TypeError('Forms cannot be nested');
    node.form = node;
    node.fields = new Map();
    node.errors = new Map();
    return;
  }
  node.form = parent;
  if (type === 'button' && (p.submit || p.reset)) {
    if (!parent || (p.submit && p.reset)) throw new TypeError('Expected one button action inside a form');
  }
  if (type === 'formError' && !parent) throw new TypeError('Expected formError inside a form');
  if (!fields.has(type)) return;
  if (p.name === undefined) {
    if (p.validate || p.required) throw new TypeError('Validation requires a field name');
    return;
  }
  if (!parent || typeof p.name !== 'string' || !p.name.trim())
    throw new TypeError('Expected a nonempty field name inside a form');
  if (parent.fields.has(p.name)) throw new TypeError('Duplicate field name: ' + p.name);
  parent.fields.set(p.name,node);
  if (!node.disabled && previous?.type === type && previous.form?.id === parent.id &&
      previous.props.name === p.name && previous.form?.errors.has(p.name) &&
      fieldValue(node) === fieldValue(previous)) {
    parent.errors.set(p.name,previous.form.errors.get(p.name));
  }
}

function message(result) {
  if (result == null || result === '') return;
  if (typeof result !== 'string') throw new TypeError('A validation error must be a string');
  return result;
}

function required(value,rule,fallback='Required') {
  if (!rule) return;
  if (value === false || value === -1 || (typeof value === 'string' && !value.trim()))
    return typeof rule === 'string' ? rule : fallback;
}

async function submit(form, key, focus, reset) {
  const enabled = [...form.fields].filter(([,node]) => !node.disabled);
  if (reset) {
    for (const [,field] of enabled) initWidget(field);
    form.errors.clear();
  }
  const values = Object.freeze(Object.fromEntries(enabled.map(([name,n]) => [name,fieldValue(n)])));
  const detail = {target:form.id, key, values};
  if (reset) {
    await form.props.onReset?.({...detail, type:'reset'});
    return;
  }

  const errors = new Map();
  for (const [name,{props}] of enabled) {
    const value = values[name];
    const error = required(value,props.required,form.props.messages?.required) ?? message(await props.validate?.(value,values));
    if (error) errors.set(name,error);
  }
  const extra = await form.props.validate?.(values);
  if (extra != null) {
    if (typeof extra !== 'object' || Array.isArray(extra)) throw new TypeError('Expected a field error map');
    for (const [name,result] of Object.entries(extra)) {
      if (!Object.hasOwn(values,name)) throw new TypeError('Unknown form field: ' + name);
      const error = message(result);
      if (error && !errors.has(name)) errors.set(name,error);
    }
  }
  // A validator can echo its argument. Protect both named and summary errors
  // before any repaint, semantic snapshot or invalid notification.
  for (const [name,field] of enabled)
    if (field.props.password && errors.has(name))
      errors.set(name,form.props.messages?.protectedError || 'Invalid entry');
  // A form validator may return its messages in a different order.
  form.errors = new Map(enabled.filter(([name]) => errors.has(name)).map(([name]) => [name,errors.get(name)]));
  if (errors.size) {
    for (const [name,field] of enabled) if (errors.has(name) && focus(field.id)) break;
    await form.props.onInvalid?.({...detail, type:'invalid', errors:Object.freeze(Object.fromEntries(form.errors))});
  } else {
    await form.props.onSubmit?.({...detail, type:'submit'});
  }
}

export async function formKey(node, key, focus, trace) {
  const {type, props:p, form} = node;
  const enter = key.name === 'enter';
  const button = type === 'button' && (p.submit || p.reset) &&
    (enter || (key.name === 'char' && key.ch === ' '));
  const submitKey = key.ctrl && key.name === 's';
  if (!button && !submitKey && !(enter && type === 'input' && p.name && !p.onActivate)) return false;
  trace?.('form',form);
  await submit(form, key, focus, !!(button && p.reset));
  return true;
}
