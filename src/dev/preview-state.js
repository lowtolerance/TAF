// Worker-local bridge. Only detached data crosses between successive workers
// for this caller. Never retain application objects, code, or resource handles.
import { snapshot } from '../runtime/migration.js';
import { initWidget } from '../ui/widgets.js';

const limit = 64 * 1024;
const invalid = () => { throw TypeError('Invalid preview checkpoint'); };

function token(type) {
  return type === Array ? 'array' : typeof type === 'function' ? 'component:' + type.name : 'tag:' + type;
}

// Keep only paths leading to state. A flat parent index avoids counting the
// depth of the JSX tree against the JSON state nesting limit.
function captureTree(root) {
  const records = [];
  function visit(node,parent) {
    for (const [position,child] of node.children ?? []) {
      const hooks = child.instance?.hooks;
      const slots = hooks?.some(h => h.cell)
        ? hooks.map(h => h.cell ? [h.kind,h.cell.value] : [h.kind]) : null;
      const index = records.length;
      records.push([parent,position,token(child.type),slots]);
      visit(child,index);
      if (!slots && records.length === index+1) records.pop();
    }
  }
  visit(root,-1);
  return records;
}

function restoreTree(records,makeCell,matched) {
  const root = {}, nodes = [];
  for (const row of records) {
    if (!Array.isArray(row) || row.length !== 4) invalid();
    const [index,position,name,slots] = row;
    if (typeof name !== 'string' || !Number.isSafeInteger(index) || index < -1 || index >= nodes.length ||
        !(typeof position === 'string' || Number.isSafeInteger(position)) ||
        (slots !== null && !Array.isArray(slots))) invalid();
    const parent = index === -1 ? root : nodes[index];
    parent.children ??= new Map();
    if (parent.children.has(position)) invalid();
    const child = {matches(type) {
      if (name !== token(type)) return false;
      if (slots) matched();
      return true;
    }};
    parent.children.set(position,child);
    nodes.push(child);
    if (slots !== null) child.instance = {hooks:slots.map(slot => {
      if (!Array.isArray(slot)) invalid();
      const [kind,value] = slot;
      const state = kind === 'useState' || kind === 'useReducer';
      if (typeof kind !== 'string' || slot.length !== (state ? 2 : 1)) invalid();
      return state ? {kind,cell:makeCell(value)} : {kind,fresh:true};
    })};
  }
  return root;
}

// As in runView, widget identity is independent of component keys. Layout
// paths are too fragile across edits, so require an id or a named form field.
function identity(node,form = node?.form) {
  if (!node || !(node.props.id || (form?.props.id && node.props.name))) return;
  const {id,type,scope,props} = node;
  return {id,type,scope:scope?.id ?? null,form:form?.id ?? null,name:props.name ?? null};
}

function matches(old,current) {
  return current && old.id === current.id && old.type === current.type &&
    old.form === current.form && old.name === current.name && old.scope === current.scope;
}

function captureWidget({type,state:s}) {
  if (type === 'checkbox') return {checked:s.checked};
  if (type === 'input' || type === 'editor') {
    const edit = {value:s.value,cursor:s.cursor,encoding:s.units?.encoding ?? null};
    if (type === 'editor') Object.assign(edit,{top:s.top,left:s.left});
    return edit;
  }
  if (type === 'table') return {
    sel:s.sel,list:{top:s.list.top},column:s.column,
    sort:s.sort && {column:s.sort.column,direction:s.sort.direction},
  };
  return {sel:s.sel,top:s.top};
}

const offset = n => Number.isSafeInteger(n) && n >= 0;
function restoreWidget(node,old) {
  const {type,props} = node;
  if (!old || typeof old !== 'object') invalid();
  if (type === 'input' || type === 'editor') {
    if (typeof old.value !== 'string' || !offset(old.cursor) ||
        (type === 'editor' && !(offset(old.top) && offset(old.left)))) invalid();
    // Rebuild text units and history. Controlled props always win. Never
    // reuse a cursor in a different text encoding or on a truncated value.
    const fresh = {...node,props:{...props,defaultValue:old.value}};
    initWidget(fresh);
    const state = node.state = fresh.state;
    if (state.value === old.value && (state.units?.encoding ?? null) === old.encoding) {
      state.cursor = Math.min(state.units?.chars.length ?? [...state.value].length,old.cursor);
      if (type === 'editor') Object.assign(state,{top:old.top,left:old.left});
    }
    return;
  }
  if (type === 'checkbox') {
    if (typeof old.checked !== 'boolean') invalid();
  } else {
    if (!Number.isSafeInteger(old.sel) || old.sel < -1) invalid();
    if (type === 'table') {
      if (!offset(old.list?.top) || !offset(old.column) || (old.sort !== null &&
          !(offset(old.sort?.column) && ['asc','desc'].includes(old.sort.direction)))) invalid();
    } else if (!offset(old.top)) invalid();
  }
  initWidget(node,old);
}

function resume(data,matched) {
  if (!Array.isArray(data.tree) || !Array.isArray(data.widgets)) invalid();
  const widgets = new Map();
  for (const w of data.widgets) {
    if (typeof w?.id !== 'string' || widgets.has(w.id)) invalid();
    widgets.set(w.id,w);
  }
  return {
    tree:makeCell => restoreTree(data.tree,makeCell,matched),
    widget(node,form) {
      const old = widgets.get(node.id);
      if (!old || node.props.password || !matches(old,identity(node,form))) return false;
      restoreWidget(node,old.state);
      matched();
      return true;
    },
    focus(mounted) {
      const node = data.focus && mounted.get(data.focus.id);
      if (!node?.stop || !matches(data.focus,identity(node))) return;
      matched();
      return node;
    },
  };
}

export function createPreviewState(restore) {
  return {
    status:'reset',
    begin(options) {
      const prior = restore;
      restore = undefined;
      this.status = 'reset';
      if (options === undefined) return {};
      const {id,version} = options ?? {};
      if (typeof id !== 'string' || !id.trim() || id.length > 128 ||
          !Number.isSafeInteger(version) || version < 1)
        throw TypeError('Expected previewState with an id of 1–128 characters and a positive integer version');
      const handoff = {
        save(root,mounted,active) {
          const widgets = [];
          for (const node of mounted.values()) {
            if (!node.widget || !node.state) continue;
            const key = identity(node);
            if (key) widgets.push({...key,state:captureWidget(node)});
          }
          return snapshot({id,version,tree:captureTree(root),widgets,focus:identity(active) ?? null},limit);
        },
      };
      if (prior !== undefined) {
        const data = snapshot(prior,limit);
        if (typeof data?.id !== 'string' || !Number.isSafeInteger(data.version)) invalid();
        if (data.id === id && data.version === version) {
          handoff.resume = resume(data,() => { this.status = 'preserved'; });
        }
      }
      return handoff;
    },
  };
}
