import { createView } from '../ui/view.js';
import { connect } from './client.js';
import { sampleQuery } from './sample.js';
import { csv, widths } from './format.js';
import { render } from './render.js';

const clamp = (n,max) => Math.max(0,Math.min(max,n));
const grid = result => ({...result,widths:widths(result),row:0,col:0,top:0,left:0});
const blank = () => grid({rows:[],columns:[],offset:0,count:0});

// The app uses TAF's regular view, screen, key and service interfaces.
// File paths and export permissions are granted by the host at launch.
export default async function sqlite(ui) {
  const m = {
    objects:[], pick:0, mode:'data', focus:'grid', data:blank(), results:blank(),
    history:[], sql:'', editor:createView(), scroll:0, sidebarTop:0,
    download:ui.services.download, web:!!ui.services.opened, title:ui.services.title || 'groove.sqlite',
  };
  const queue = [];
  let db, quit=false;
  const selected = () => m.mode==='sql' ? m.results : m.data;
  const message = (text,error=false) => { m.message={text,error}; };
  const modal = (kind,index=0) => { m.modal={kind,index,scroll:0,trail:[]}; };

  // Most operations finish before the busy indicator appears. For slower
  // queries, keep reading resize/cancel and preserve normal typeahead.
  async function request(client,method,options) {
    let done=false, response, error, timer;
    const work = client.request(method,options)
      .then(value=>{response=value;},reason=>{error=reason;}).finally(()=>{done=true;});
    await Promise.race([work,new Promise(resolve=>{timer=setTimeout(resolve,120);})]);
    clearTimeout(timer);
    if (!done && !db) await work;
    if (!done) {
      m.busy=true;
      render(ui,m);
      while (!done) {
        const key = await ui.key(75);
        if (key?.name==='escape' && !queue.length) client.cancel();
        else if (key?.name==='resize') render(ui,m);
        else if (key && queue.length<1024) queue.push(key);
      }
      m.busy=false;
    }
    if (error) throw error;
    return response;
  }

  async function browse({object=m.object,offset=0,filter=m.filter,sort=m.sort}={}) {
    if (!object) return;
    const {result} = await request(db,'browse',{name:object.name,offset,filter,sort});
    const same = object.name===m.object?.name;
    const col = same ? clamp(m.data.col,result.columns.length-1) : 0;
    m.data = {...grid(result),col};
    Object.assign(m,{object,filter,sort,scroll:0});
  }

  async function open(source,title) {
    const next = connect(source,ui.signal);
    let objects;
    try { objects = (await request(next,'catalog')).result; }
    catch (error) { next.close(); throw error; }
    db?.close();
    db = next;
    const object = objects[0];
    const sample = !source.bytes && !source.file;
    const sql = sample ? sampleQuery : object ?
      'SELECT * FROM "'+object.name.replaceAll('"','""')+'" LIMIT 100;' : 'SELECT sqlite_version();';
    Object.assign(m,{objects,object,filter:'',sort:null,pick:0,mode:'data',focus:'grid',
      title,sql:sql.replace(/[\x00-\x09\x0b-\x1f\x7f-\x9f]/g,' '),sample,
      results:blank(),data:blank(),history:[],editor:createView(),sidebarTop:0,scroll:0,
      modal:null,filtering:false,sqlError:null,lastQuery:null});
    await browse();
  }

  async function choose(index) {
    const object=m.objects[index];
    if (!object) return;
    m.pick=index;
    m.filtering=false;
    if (m.mode==='sql') m.mode='data';
    m.focus='grid';
    if (m.object?.name===object.name && m.data.info) return;
    Object.assign(m,{object,filter:'',sort:null,data:blank(),scroll:0});
    await browse();
  }

  async function execute(plan=false) {
    m.sqlError = null;
    try {
      const {result,ms} = await request(db,'query',{text:m.sql,plan});
      m.results=grid(result);
      m.lastQuery={text:m.sql,ms,plan};
      m.history=[m.sql,...m.history.filter(text=>text!==m.sql)].slice(0,25);
      m.focus='results';
    } catch (error) {
      m.results=blank();
      m.sqlError=error.message;
      m.lastQuery=null;
      m.focus='editor';
    }
  }

  function startFilter() {
    if (!m.object) return;
    m.mode='data';
    m.filtering=true;
    m.term=m.filter;
    m.input=createView();
    m.focus='grid';
  }

  async function action(name,index,second,double=false) {
    const g=selected();
    switch (name) {
      case 'help': return modal('help');
      case 'tab': return dispatch({name:'tab'});
      case 'back': return dispatch({name:'escape'});
      case 'sidebar':
        m.filtering=false;
        if (m.mode==='sql') m.mode='data';
        m.focus=m.focus==='sidebar' ? 'grid' : 'sidebar';
        return;
      case 'quit': quit=true; return;
      case 'close':
        if (m.modal?.trail.length) {
          m.modal.trail.pop();
          m.modal.scroll=0;
        } else m.modal=null;
        return;
      case 'table': return choose(index);
      case 'data': case 'schema': case 'sql':
        m.filtering=false;
        m.mode=name;
        m.scroll=0;
        m.focus=name==='sql' ? 'editor' : 'grid';
        if (name==='sql' && !m.lastQuery && !m.sqlError && m.sample && m.sql===sampleQuery) {
          await execute();
          m.focus='editor';
        }
        return;
      case 'field': m.filtering=false; m.mode='data'; m.focus='grid'; m.data.col=index; return;
      case 'column': g.col=clamp(index,g.columns.length-1); return;
      case 'filter': return startFilter();
      case 'apply':
        await browse({filter:m.term});
        m.filtering=false;
        return;
      case 'clearFilter': m.term=''; return;
      case 'reset':
        await browse({filter:''});
        m.filtering=false;
        return;
      case 'sort': {
        if (!m.data.columns.length) return;
        const column=index ?? g.col;
        g.col=column;
        const prev=m.sort?.column===column ? m.sort : null;
        const sort=prev?.desc ? null : {column,desc:!!prev};
        await browse({sort});
        m.focus='grid';
        return;
      }
      case 'cell':
        g.row=index; g.col=second;
        m.focus=m.mode==='sql' ? 'results' : 'grid';
        if (double) modal('record');
        return;
      case 'record': if (g.rows.length) modal('record'); return;
      case 'follow': {
        const d=m.modal;
        if (d.trail.length>=8) return message('Eight links deep. Esc returns to the previous record.');
        const record=d.trail.at(-1) ?? g;
        const {result}=await request(db,'related',{id:index,columns:record.columns,
          row:record.rows[record.row],foreign:record.info.foreign});
        d.trail.push(result);
        d.scroll=0;
        return;
      }
      case 'chart': {
        if (m.mode==='schema') return;
        const numeric=g.columns.map((c,i)=>i).filter(i=>g.rows.some(row=>
          ['integer','real'].includes(row[i].kind) && Number.isFinite(+row[i].text)));
        if (!numeric.length) return message('Select a result with a numeric column to chart.');
        const index=numeric.indexOf(g.col);
        modal('chart',index>=0 ? index : numeric.length-1);
        m.modal.metrics=numeric;
        return;
      }
      case 'metric': {
        const d=m.modal;
        d.index=(d.index+index+d.metrics.length)%d.metrics.length;
        return;
      }
      case 'row': g.row=clamp(g.row+index,g.rows.length-1); if (m.modal) m.modal.scroll=0; return;
      case 'next': if (g.more) await browse({offset:g.offset+g.rows.length}); return;
      case 'prev': if (g.offset) await browse({offset:Math.max(0,g.offset-g.pageSize)}); return;
      case 'refresh': {
        const {result:objects}=await request(db,'catalog');
        m.objects=objects;
        const index=objects.findIndex(o=>o.name===m.object?.name);
        if (index<0) {
          m.object=undefined; m.data=blank(); m.pick=0;
          if (objects.length) await choose(0);
        } else {
          m.pick=index;
          try { await browse({offset:m.data.offset}); }
          catch { await browse({sort:null}); }
        }
        message('Refreshed');
        return;
      }
      case 'run': return execute();
      case 'plan': return execute(true);
      case 'edit': m.focus='editor'; return;
      case 'clear': m.sql=''; m.sqlError=null; m.focus='editor'; return;
      case 'history':
        if (m.history.length) modal('history');
        else message('Run a query to add it to history.');
        return;
      case 'recall': m.sql=m.history[index]; m.modal=null; m.focus='editor'; m.sqlError=null; return;
      case 'csv': {
        if (!m.download) return message('Start taf sqlite with --csv <new-file> to enable export.');
        if (m.mode==='schema' || !g.columns.length) return message('Select data or a query result to export.');
        const filename=m.mode==='sql' ? 'query' : m.object.name.replace(/[^\w-]/g,'_').slice(0,64);
        await m.download(filename+'.csv',csv(g));
        message('Exported '+g.rows.length+(g.rows.length===1 ? ' row' : ' rows')+' from this '+(m.mode==='sql' ? 'result' : 'page')+'.');
        return;
      }
    }
  }

  function navigate(key,index,last,step) {
    const delta={up:-1,down:1,pageup:-step,pagedown:step,home:-Infinity,end:Infinity}[key];
    return clamp(index+(delta || 0),last);
  }

  async function dispatch(key) {
    if (key.name==='resize') return;
    m.message=null;
    if (key.name==='database') {
      const previous=db;
      try {
        await open({bytes:key.bytes},key.title);
        ui.services.opened?.(m.title);
      } catch (error) {
        ui.services.opened?.(m.title,previous===db ? error.message : undefined);
        message(error.message,true);
      }
      return;
    }
    if (key.name==='export') return action('csv');
    if (key.name==='pointer') {
      const hit=m.hits.findLast(({x,y,w,h})=>key.x>=x && key.x<x+w && key.y>=y && key.y<y+h);
      if (hit?.name==='edit') {
        m.focus='editor';
        return m.editor.dispatch({name:'place',row:key.y-hit.y,col:key.x-hit.x});
      }
      if (hit) return action(hit.name,hit.index,hit.second,key.double);
      return;
    }
    const {name,ctrl}=key, ch=key.ch?.toLowerCase();
    const g=selected();
    if (m.modal) {
      const dialog=m.modal;
      if (name==='escape' || name==='f1') return action('close');
      if (dialog.kind==='history') {
        if (name==='enter') return action('recall',dialog.index);
        dialog.index=navigate(name,dialog.index,m.history.length-1,dialog.page);
      } else {
        if (name==='enter') return action('close');
        if (dialog.kind==='chart' && ['left','right'].includes(name)) return action('metric',name==='left' ? -1 : 1);
        if (dialog.kind==='record') {
          const id=dialog.links?.[Number(ch)-1];
          if (id!==undefined) return action('follow',id);
          if (dialog.trail.length) {
            if (name==='left') return action('close');
          } else if (['left','right'].includes(name)) return action('row',name==='left' ? -1 : 1);
        }
        dialog.scroll=navigate(name,dialog.scroll,dialog.max,dialog.page);
      }
      return;
    }
    if (m.filtering) {
      if (name==='escape') { m.filtering=false; return; }
      if (name==='enter') return action('apply');
      if (ctrl && name==='u') return action('clearFilter');
      return m.input.dispatch(key);
    }
    if (name==='f1') return action('help');
    if (name==='f2') return action('data');
    if (name==='f3') return action('schema');
    if (name==='f4') return action('sql');
    if (name==='f8') return action('chart');
    if (name==='escape') {
      if (m.mode!=='data') return action('data');
      if (m.filter) return action('reset');
      if (m.focus==='sidebar') { m.focus='grid'; return; }
      return action('quit');
    }
    if (name==='tab' || name==='backtab') {
      if (m.mode==='sql') m.focus=m.focus==='editor' ? 'results' : 'editor';
      else m.focus=m.focus==='sidebar' ? 'grid' : 'sidebar';
      return;
    }
    if (m.mode==='sql') {
      if (name==='f5' || ctrl && name==='r') return action('run');
      if (name==='f6' || ctrl && name==='p') return action('plan');
      if (name==='f7') return action('history');
      if (ctrl && name==='u') return action('clear');
      if (m.focus==='editor') return m.editor.dispatch(key);
      if (ch==='e') return action('edit');
    }
    if (ch==='?') return action('help');
    if (ch==='b') return action('data');
    if (ch==='s') return action('schema');
    if (ch==='q') return action('sql');
    if (ch==='x') return action('csv');
    if (ch==='v') return action('chart');
    if (ch==='r') return action(m.mode==='sql' ? 'run' : 'refresh');
    if (ch==='/' && m.mode!=='sql') return action('filter');
    if (m.focus==='sidebar') {
      if (name==='enter' || name==='right') return choose(m.pick);
      m.pick=navigate(name,m.pick,m.objects.length-1,m.sidePage);
      return;
    }
    if (m.mode==='schema') {
      m.scroll=navigate(name,m.scroll,m.maxScroll,m.page);
      return;
    }
    if (m.mode==='data') {
      if (ch===' ') return action('sort');
      if (ch===']' || (name==='pagedown' && g.row===g.rows.length-1)) return action('next');
      if (ch==='[' || (name==='pageup' && g.row===0)) return action('prev');
    }
    if (name==='left' || name==='right') g.col=clamp(g.col+(name==='left' ? -1 : 1),g.columns.length-1);
    if (name==='enter') return action('record');
    g.row=navigate(name,g.row,g.rows.length-1,m.page);
  }

  try {
    try { await open({file:ui.services.database},m.title); }
    catch (error) { if (!db) throw error; message(error.message,true); }
    while (!quit) {
      render(ui,m);
      const key=queue.shift() ?? await ui.key();
      try { await dispatch(key); }
      catch (error) { message(error.message,true); }
    }
  } finally { db?.close(); }
}
