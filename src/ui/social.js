import {createElement as h} from './node.js';
import {createScrollReader,ScrollView} from './declarative.js';
import {literal} from './literal.js';

function clean(text,max) {
  if (typeof text!=='string' || text.length>max) throw TypeError('Expected bounded display text');
  return literal(text).replace(/[\p{Bidi_Control}\p{Zl}\p{Zp}]/gu,'?');
}
function capacity(n) {
  if (!Number.isInteger(n) || n<1 || n>1024) throw RangeError('Expected capacity between 1 and 1024');
  return n;
}

// A message history belongs to one caller and one channel. Keep logical
// anchors across eviction without retaining old app events or credentials.
export function createMessageFeed({limit=256,follow=true}={}) {
  capacity(limit);
  let reader=createScrollReader([],{follow}),serial=0,unread=0,dirty=false;
  const blocks=[];
  function append({user,text,time}) {
    const prefix=time===undefined ? '' : '['+clean(time,32)+'] ';
    const block={id:'m'+(++serial),text:prefix+clean(user,64)+': '+clean(text,4096)};
    if (reader.following) unread=0;
    else unread=Math.min(limit,unread+1);
    blocks.push(block);
    if (blocks.length>limit) {
      blocks.shift();
      dirty=true;
    } else reader.append(block);
  }
  return Object.freeze({
    append,
    get size(){return blocks.length;},
    get unread(){return reader.following ? 0 : unread;},
    get following(){return reader.following;},
    latest(){unread=0;reader.follow(true);},
    clear(){dirty=false; blocks.length=unread=0; reader=createScrollReader([],{follow});},
    render({accessibleLabel='Messages',...props}) {
      // Multiple events before a repaint require at most one bounded rebuild.
      if (dirty) {
        const anchor=reader.anchor;
        const keep=!reader.following && anchor && blocks.some(block=>block.id===anchor.id);
        reader=createScrollReader(blocks,{follow:reader.following,anchor:keep ? anchor : undefined});
        dirty=false;
      }
      if (reader.following) unread=0;
      return h(ScrollView,{wrap:'word',...props,reader,
        accessibleLabel:accessibleLabel+(unread?' ('+unread+' unread)':'')});
    },
  });
}
export function MessageFeed({feed,...props}) { return feed.render(props); }

function person({user,app}) { return {user:clean(user,64),app:clean(app,64)}; }
const identity=({user,app})=>JSON.stringify([user,app]);
function roster(source) {
  const rows=source.snapshot();
  if (!Array.isArray(rows) || rows.length>4096) throw RangeError('Expected up to 4096 presence entries');
  return Array.from(rows,person);
}

// Read only the host-filtered roster. Recheck the pair at activation rather
// than resolving a stale numeric index against a different caller.
export function PresenceList({source,onActivate,emptyText='Nobody online',accessibleLabel='Online',...layout}) {
  const rows=roster(source);
  if (!rows.length) return h('status',{...layout,label:clean(emptyText,256)});
  return h('menu',{...layout,accessibleLabel,itemKeys:rows.map(identity),items:rows.map(row=>({
    label:row.user+' / '+row.app,
    action:()=>{
      const current=roster(source).find(p=>p.user===row.user && p.app===row.app);
      if (current) return onActivate?.(current);
    },
  }))});
}

// Use the publisher's clock domain, including for the final activation check.
// The optional host callback can capture an invitation. It never enters JSX.
export function createNotificationCenter({limit=64,now=()=>performance.now()}={}) {
  capacity(limit);
  const items=new Map();
  let serial=0,selected;
  function sweep() {
    const time=now();
    if (!Number.isFinite(time)) throw TypeError('Expected a finite notification clock');
    for (const [id,item] of items) if (item.expiresAt<=time) items.delete(id);
    return time;
  }
  function push({user,app,text,level='info',expiresAt},activate) {
    if (!Number.isFinite(expiresAt) || !['info','warning'].includes(level) ||
        (activate!==undefined && typeof activate!=='function')) throw TypeError('Invalid notification');
    const item={key:Symbol(),...person({user,app}),text:clean(text,256),level,expiresAt,activate,read:false};
    if (expiresAt<=sweep()) return;
    if (items.size>=limit) items.delete(items.keys().next().value);
    const id=++serial;
    items.set(id,item);
    return id;
  }
  function unread() { return [...items.values()].filter(item=>!item.read).length; }
  return Object.freeze({
    push,sweep,
    get unread(){sweep();return unread();},
    get size(){sweep();return items.size;},
    dismiss:id=>items.delete(id),
    clear:()=>items.clear(),
    render({accessibleLabel='Notifications',emptyText='No notifications',...layout}) {
      sweep();
      if (!items.size) return h('status',{...layout,label:clean(emptyText,256)});
      const entries=[...items].reverse();
      const index=Math.max(0,entries.findIndex(([id])=>id===selected));
      return h('menu',{...layout,accessibleLabel:accessibleLabel+' ('+unread()+' unread)',
        selected:index,itemKeys:entries.map(([,item])=>item.key),
        onChange:({value})=>{selected=entries[value][0];},
        onKey:event=>{
          if (event.key.name!=='delete' || event.defaultPrevented) return;
          event.preventDefault();
          event.stopPropagation();
          items.delete(entries[index][0]);
        },
        items:entries.map(([id,item])=>({
          label:(item.read?'  ':'* ')+(item.level==='warning'?'! ':'')+item.user+': '+item.text,
          action:()=>{
            sweep();
            if (items.get(id)!==item) return;
            selected=id;
            item.read=true;
            const action=item.activate;
            item.activate=undefined;
            return action?.(id);
          },
        })),
      });
    },
  });
}
export function NotificationCenter({center,...props}) { return center.render(props); }

// No retained frame or input channel. Missing/revoked views replace old cells
// on the next draw. The host chooses the permitted mode and owns cleanup.
export function SpectatorView({view,title='Spectator',unavailable='View unavailable',footer,...box}) {
  const frame=view?.read();
  const full=frame?.mode==='full';
  const lines=frame?.lines;
  const valid=(full || frame?.mode==='pip') && Array.isArray(lines) && lines.length>0 && lines.length<=24;
  const name=clean(title,128);
  return h('box',{...box,title:name,fillInside:true},
    h('container',{grow:1},({cols,rows})=>{
      const hint=valid && footer && rows>1;
      const visible=valid ? lines.slice(0,rows-Number(!!hint)) : [unavailable];
      return h('column',{w:cols,h:rows},
        visible.map(line=>h('text',{w:cols,h:1,overflow:'clip'},clean(line,256))),
        hint && h('status',{w:cols,h:1,label:clean(footer,256)}));
    }));
}
