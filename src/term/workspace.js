// A host owns the authenticated account and the one physical input loop.
// Only JSON checkpoints cross connections. Functions and grants never do.
export function workspace({owner,apps,load,save,now=Date.now,ttl=86400000,limit=6}) {
  if (typeof owner!=='string' || !owner || owner.length>128 ||
      !Number.isSafeInteger(ttl) || ttl<1 || !Number.isInteger(limit) || limit<1 || limit>9)
    throw RangeError('Invalid workspace policy');
  const ids=Object.keys(apps);
  if (!ids.length || ids.length>9 || ids.some(id=>! /^[a-z][a-z0-9-]{0,31}$/.test(id)))
    throw RangeError('Expected one to nine registered tasks');
  if (ids.some(id=>typeof apps[id].open!=='function' && typeof apps[id].paint!=='function'))
    throw TypeError('A task needs open or paint');
  const initial={version:1,owner,active:null,items:[],inside:false};
  const app=id=>ids.includes(id) ? apps[id] : undefined;
  function decode(raw) {
    if (typeof raw!=='string' || raw.length>32768) return;
    const data=JSON.parse(raw);
    if (!data || data.owner!==owner || data.version!==1 || typeof data.inside!=='boolean' ||
        !Number.isSafeInteger(data.at) || data.at>now() || now()-data.at>=ttl ||
        !Array.isArray(data.items) || data.items.length>limit) return;
    const seen=new Set();
    for (const item of data.items) {
      if (!item || seen.has(item.id) || !app(item.id)?.valid(item.state)) return;
      seen.add(item.id);
    }
    if (data.active!==null && !seen.has(data.active)) return;
    return data;
  }
  let data;
  const raw=load(owner);
  try { data=decode(raw); } catch { /* malformed or obsolete checkpoint */ }
  data??=initial;
  let closed=false,busy=false;
  const allowed=id=>!apps[id].available || apps[id].available()===true;
  const idle=()=>{if(busy) throw Error('Task in progress');};
  function change(fn) {
    idle();
    if (closed) throw Error('Workspace detached');
    const draft=structuredClone(data);
    fn(draft,now());
    draft.at=now();
    const encoded=JSON.stringify(draft);
    const next=decode(encoded);
    if (!next) throw RangeError('Invalid or oversized checkpoint');
    save(owner,encoded);
    data=next;
  }
  const find=(state,id)=>state.items.find(item=>item.id===id);
  return Object.freeze({
    get available(){return data.items.length<limit;},
    get hosted(){return !!(data.active && app(data.active).open);},
    get active(){return data.active;},
    get interrupted(){return data.inside;},
    list(){
      return ids.map(id=>{
        const item=find(data,id), a=apps[id];
        if(!allowed(id)) return {id,title:a.title,status:'locked',detail:''};
        return {id,title:a.title,status:!item?'start':data.inside && data.active===id?'active':
          a.background?'background':'suspended',detail:item?a.summary?.(structuredClone(item.state),now())??'':''};
      });
    },
    enter(){change(d=>{d.inside=true;});},
    leave(){change(d=>{d.inside=false;});},
    select(id){
      if (id!==null && !app(id)) throw RangeError('Unknown task');
      if (id!==null && !allowed(id)) throw Error('Task unavailable');
      change((d,t)=>{
        if (id!==null && !find(d,id)) {
          if (d.items.length>=limit) throw RangeError('Task limit reached');
          d.items.push({id,state:apps[id].start(t)});
        }
        d.active=id;
      });
    },
    stop(id){
      change(d=>{
        d.items=d.items.filter(item=>item.id!==id);
        if (d.active===id) d.active=null;
      });
    },
    async launch(ui){
      idle();
      const id=data.active;
      if (closed || !data.inside || !id || !apps[id].open) throw Error('No hosted task');
      ui.signal?.throwIfAborted();
      if (!allowed(id)) { this.select(null);return 'locked'; }
      let result;
      busy=true;
      try { result=await apps[id].open(ui); }
      finally { busy=false; }
      // An adapter may handle the disconnect itself. Leave the last
      // foreground checkpoint intact when the transport went away.
      ui.signal?.throwIfAborted();
      if (result==='parked') { this.select(null);return 'parked'; }
      this.stop(id);
      return 'closed';
    },
    async discard(id){
      idle();
      if (closed || !find(data,id) || !allowed(id)) throw Error('Task unavailable');
      busy=true;
      try { await apps[id].stop?.(); }
      finally { busy=false; }
      this.stop(id);
    },
    dispatch(key){
      if (!data.inside || !data.active || !allowed(data.active)) return;
      change((d,t)=>apps[d.active].input?.(find(d,d.active).state,key,t));
    },
    tick(){
      if (closed || busy) return;
      const due=data.items.filter(({id})=>apps[id].tick && allowed(id) && (apps[id].background || (data.inside && id===data.active)));
      if (due.length) change((d,t)=>{
        for (const {id} of due) apps[id].tick(find(d,id).state,t);
      });
    },
    paint(screen){
      if (closed || !data.inside || !data.active || this.hosted || !allowed(data.active)) return;
      apps[data.active].paint(screen,structuredClone(find(data,data.active).state),now());
    },
    detach(){closed=true;},
  });
}

// The calling host can wrap read() for its own interrupt policy. A timeout
// samples current state once, never queues missed seconds or opens a reader.
export async function taskSwitcher(ui,desk,{title='TASKS',initialTask,read=ms=>ui.key(ms),onError}={}) {
  let selected=0,confirm=false,notice='',next=performance.now()+1000;
  function open(row) {
    if (!row || row.status==='locked') notice='Task unavailable';
    else if (row.status==='start' && !desk.available) notice='Task limit reached. Close one with X.';
    else desk.select(row.id);
  }
  const clean=s=>String(s).replace(/[\x00-\x1f\x7f-\x9f]/g,' ');
  desk.enter();
  let direct=initialTask!==undefined;
  if (direct) {
    const row=desk.list().find(r=>r.id===initialTask);
    if(desk.active) desk.select(null);
    open(row);
    if (!desk.active) direct=false;
  }
  for (;;) {
    if (performance.now()>=next) { desk.tick(); next=performance.now()+1000; }
    const rows=desk.list(),s=ui.screen;
    const line=(y,text,fg=7,bg=0)=>s.put(1,y,clean(text).slice(0,Math.max(0,s.cols-2)),{fg,bg});
    s.clear({bg:0});s.hideCursor();
    if (desk.active) {
      selected=rows.findIndex(r=>r.id===desk.active);
      if (rows[selected].status==='locked') {
        desk.select(null);notice='Task unavailable';direct=false;continue;
      }
      if (desk.hosted) {
        let result;
        try { result=await desk.launch(ui); }
        catch(error) {
          ui.signal?.throwIfAborted();
          if (!onError) throw error;
          onError(error,desk.active);
          desk.select(null);
          notice='Could not open task';
        }
        if (result==='closed' && direct) {desk.leave();return;}
        if (result==='locked') notice='Task unavailable';
        direct=false;
        continue;
      }
      desk.paint(s);
      line(s.rows-1,'F7 / Esc  Tasks',14);
    } else {
      line(0,title,15,4);
      const height=Math.max(1,s.rows-4),top=Math.max(0,selected-height+1);
      rows.slice(top,top+height).forEach(({title,status,detail},j)=>{
        const i=top+j, focus=i===selected;
        line(j+2,(i+1)+' '+title.padEnd(14)+' '+status.padEnd(10)+' '+detail,focus?0:7,focus?11:0);
      });
      line(s.rows-2,confirm?'Close this task? Y / N':'Enter open   X close   Esc back',confirm?12:14);
      line(s.rows-1,notice || rows[selected].detail,notice?12:7);
    }
    ui.flush();
    const k=await read(Math.max(1,Math.ceil(next-performance.now())));
    if (!k) continue;
    notice="";
    if (['resize','refresh'].includes(k.name)) continue;
    const ch=k.name==='char'?k.ch.toLowerCase():'';
    if (confirm) {
      if (ch==='y') {
        try { await desk.discard(rows[selected].id); }
        catch(error) {
          ui.signal?.throwIfAborted();
          onError?.(error,rows[selected].id);
          notice='Could not close task';
        }
      }
      confirm=false;
    } else if (k.name==='escape'||k.name==='f7') {
      if (!desk.active) {desk.leave();return;}
      desk.select(null);direct=false;
    } else if (desk.active) desk.dispatch(k);
    else if (k.name==='up'||k.name==='down')
      selected=(selected+(k.name==='up'?-1:1)+rows.length)%rows.length;
    else if (ch==='x' && !['start','locked'].includes(rows[selected].status)) confirm=true;
    else if (k.name==='enter') open(rows[selected]);
    else if (/^[1-9]$/.test(ch) && rows[Number(ch)-1]) open(rows[Number(ch)-1]);
  }
}
