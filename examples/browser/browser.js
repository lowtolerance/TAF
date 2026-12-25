// Tabs, history, loading, links and forms. No drawing and no keys, so another
// host or another interface can drive the same browser.
import {parseHTML,walk,textContent} from './engine/html.js';
import {parseCSS,mediaMatches} from './engine/css.js';
import {computeStyles} from './engine/style.js';
import {layoutPage,imageSource,selectOptions} from './engine/layout.js';
import {createNet,decodeText,sameSite,NetError} from './engine/net.js';
import {createDecoder} from './engine/decoder.js';
import {ART_EXT,renderArt} from '@lowtolerance/taf/term/ansi';
import {PALETTE16} from '@lowtolerance/taf/term/caps';
import {rgb} from '@lowtolerance/taf/term/screen';
import * as pages from './pages.js';

const WEB = /^https?:$/, OPENS = /^(https?|gopher|gemini|finger|about):$/;
const KEEP = 12, MAX_IMAGES = 60, MAX_SHEETS = 24;

export const dark = {
  bg:rgb(13,17,25),fg:rgb(200,211,230),link:rgb(111,211,255),heading:rgb(255,180,84),code:rgb(166,218,149),dim:rgb(101,113,136),paper:[13,17,25,1],
};

/** Decide what a person meant by the text in the address bar. */
export function readAddress(text,search,schemes = []) {
  const s = text.trim();
  if (!s) return;
  if (/^(about|data):/i.test(s)) return {url:s};
  const scheme = /^([a-z][a-z0-9+.-]*):\/\//i.exec(s);
  if (scheme) { try { return {url:new URL(s).href}; } catch { return {url:search(s)}; } }
  if (schemes.some(name=>s.startsWith(name+':'))) return {url:s};
  if (!/\s/.test(s) && /^(localhost|\[[0-9a-f:]+\]|[\p{L}\p{N}_-]+(\.[\p{L}\p{N}_-]+)+\.?)(:\d{1,5})?([/?#].*)?$/iu.test(s) && !/^\d+(\.\d+)?$/.test(s)) {
    const local = /^(localhost|\[|\d+\.\d+\.\d+\.\d+)/i.test(s), known = /^gopher\./i.test(s) ? 'gopher://' : undefined;
    try { return {url:new URL((known ?? (local ? 'http://' : 'https://'))+s).href,fallback:!local && !known ? new URL('http://'+s).href : undefined}; } catch { /* search for it */ }
  }
  return {url:search(s)};
}

function article(doc) {
  const by = test=>{ let best, size = 0; walk(doc.body,n=>{ if (n.tag && test(n)) { const l = textContent(n).length; if (l > size) { best = n; size = l; } } }); return size > 400 ? best : undefined; };
  const marked = by(n=>n.tag === 'article' || n.attrs.role === 'article') ?? by(n=>n.tag === 'main' || n.attrs.role === 'main' || n.attrs.id === 'content');
  if (marked) return marked;
  const score = new Map();
  walk(doc.body,n=>{
    if (n.tag !== 'p' && n.tag !== 'pre' && n.tag !== 'blockquote') return;
    const l = textContent(n).trim().length;
    if (l < 40) return;
    score.set(n.parent,(score.get(n.parent) ?? 0)+l);
    if (n.parent.parent) score.set(n.parent.parent,(score.get(n.parent.parent) ?? 0)+l/2);
  });
  return [...score].sort((a,b)=>b[1]-a[1])[0]?.[0] ?? doc.body;
}

export function createBrowser(options = {}) {
  const {home = 'about:home',save,external,preferences,start,onChange = ()=>{},encoding = 'utf8',blocks = 'quadrant'} = options;
  const search = options.search ?? (q=>'https://lite.duckduckgo.com/lite/?q='+encodeURIComponent(q));
  const schemes = options.schemes ?? {};
  const net = options.net ?? createNet({allowPrivate:options.allowPrivate,schemes});
  const decoder = createDecoder();
  const tabs = [], visited = [];
  let current = 0, serial = 0, closed = false, pictures = options.pictures ?? true, mode = 'page', notice = '';
  let bookmarks = [];
  try { bookmarks = (preferences?.read().data?.bookmarks ?? []).filter(b=>typeof b?.url === 'string').slice(0,500); } catch { /* start empty */ }

  const change = ()=>{ if (!closed) onChange(); };
  const tab = ()=>tabs[current];
  const entry = ()=>tab()?.history[tab().at];
  function say(text) { notice = text; change(); }

  function saveBookmarks() {
    try { preferences?.update(1,data=>({...(data && typeof data === 'object' && !Array.isArray(data) ? data : {}),bookmarks})); }
    catch { say('This bookmark could not be saved for next time.'); }
  }

  // ---- turning a response into a page ----------------------------------------

  function build(url,html,extra = {}) {
    const doc = parseHTML(html);
    let base = url, title = '', refresh, focus;
    walk(doc.root,n=>{
      if (n.tag === 'base' && n.attrs.href && base === url) { try { base = new URL(n.attrs.href,url).href; } catch { /* keep the page's own */ } }
      else if (n.tag === 'title' && !title) title = textContent(n).replace(/\s+/g,' ').trim();
      else if (n.tag === 'meta' && /^refresh$/i.test(n.attrs['http-equiv'] ?? '')) refresh ??= n.attrs.content;
      else if (n.attrs?.autofocus !== undefined) focus ??= n;
      return n.tag !== 'svg';
    });
    if (!WEB.test(new URL(base).protocol)) base = url;
    return {url,base,doc,title:title || url,refresh,sheets:[],images:new Map(),fields:new Map(),scroll:0,left:0,focus,version:0,source:html,...extra};
  }

  function render(response) {
    const url = response.url.href, type = response.type.split(';')[0].trim().toLowerCase();
    let name = 'file';
    try { name = decodeURIComponent(response.url.pathname.split('/').pop()) || response.url.hostname; } catch { name = response.url.hostname; }
    name = (/filename="?([^";]+)/i.exec(response.disposition)?.[1] ?? name).replace(/[\\/\x00-\x1f\x7f<>:"|?*]/g,'_').replace(/^\.+/,'').slice(0,120) || 'file';
    const attached = /^\s*attachment/i.test(response.disposition), {data} = response;
    const saved = {download:{name,type,data},status:response.status,cut:response.truncated};
    const looksHTML = !type && /^\s*<(!doctype|html|head|body|title|h1|p|a|table)/i.test(data.toString('latin1',0,512));
    if (!attached) {
      if (/^(text\/html|application\/xhtml\+xml)$/.test(type) || looksHTML)
        return build(url,decodeText(data,response.type,{html:true}),{...saved,trusted:response.trusted});
      if (ART_EXT.test(name) && data.length < 2e6 && !/^(image|audio|video)\//.test(type)) return art(url,name,data,saved);
      if (/^image\/(png|jpeg|jpg|gif|x-unknown)$/.test(type)) {
        const page = build(url,pages.picture(name,url),saved);
        page.given = {[url]:data};
        return page;
      }
      if (/^(text\/|application\/(json|javascript|xml|ld\+json|rss\+xml|atom\+xml|x-sh|toml|yaml|x-yaml))|\+(json|xml)$/.test(type) || (!type && !data.subarray(0,1024).includes(0))) {
        let text = decodeText(data,response.type);
        if (/json/.test(type) && text.length < 2e6) try { text = JSON.stringify(JSON.parse(text),null,2); } catch { /* show it as sent */ }
        return build(url,pages.plain(name,text),saved);
      }
    }
    return build(url,pages.file(saved.download,url,!!save),{...saved,internal:true});
  }

  // ANSI art skips the engine. TAF already knows how to draw it.
  function art(url,name,data,extra) {
    const {canvas,sauce} = renderArt(data), rows = [];
    for (let y = 0; y < canvas.rows; y++) {
      const a = y*canvas.cols, b = a+canvas.cols;
      const row = {ch:canvas.ch.slice(a,b).map(c=>c || ' '),fg:Int32Array.from(canvas.fg.slice(a,b)),bg:Int32Array.from(canvas.bg.slice(a,b),c=>c < 0 ? -2 : c),at:Uint8Array.from(canvas.at.slice(a,b)),link:new Int32Array(canvas.cols)};
      rows.push(row);
    }
    const credit = [sauce?.author,sauce?.group].filter(Boolean).join(' / ');
    const page = build(url,'<title></title>',extra);
    page.title = (sauce?.title || name)+(credit ? ' by '+credit : '');
    page.art = {rows,width:canvas.cols,height:rows.length,targets:[],anchors:new Map(),marks:[],background:rgb(...PALETTE16[0]),color:rgb(...PALETTE16[7])};
    return page;
  }

  const env = (width,height)=>({width:width*8,height:height*16,dark:false});

  async function loadSheets(page,signal,size) {
    const jobs = [], media = env(...size);
    walk(page.doc.root,n=>{
      if (n.tag === 'svg') return false;
      if (n.tag === 'style' && mediaMatches(n.attrs.media ?? '',media)) jobs.push({text:n.children[0]?.text ?? ''});
      else if (n.tag === 'link' && n.attrs.href && /(^|\s)stylesheet(\s|$)/i.test(n.attrs.rel ?? '') && !/alternate/i.test(n.attrs.rel) && mediaMatches(n.attrs.media ?? '',media)) jobs.push({href:n.attrs.href});
    });
    let count = 0, bytes = 0;
    const late = AbortSignal.any([signal,AbortSignal.timeout(6000)]);
    async function sheet(job,base,depth) {
      let {text} = job, from = base;
      if (text === undefined) {
        const url = part(job.href,base,page);
        if (!url || ++count > MAX_SHEETS) return [];
        try {
          const r = await net.load(url,{signal:late,accept:'text/css,*/*;q=0.1',from:new URL(page.url),limit:1.5e6});
          if (r.status >= 400 || /html/.test(r.type)) return [];
          bytes += r.data.length;
          if (bytes > 4e6) return [];
          text = decodeText(r.data,r.type);
          from = r.url.href;
        } catch { return []; }
      }
      const css = {text,from};
      const imports = depth < 3 && /@import/i.test(text) ? (await Promise.all(parseCSS(text,media).imports.map(href=>sheet({href},from,depth+1)))).flat() : [];
      return [...imports,css];
    }
    page.sheets = (await Promise.all(jobs.map(j=>sheet(j,page.base,0)))).flat();
  }

  // Parts of a page may come from the web or, on a host's own page, the host.
  function part(href,base,page) {
    let url;
    try { url = new URL(href,base); } catch { return; }
    if (url.protocol === 'data:') return url;
    const page0 = new URL(page.url);
    if (WEB.test(url.protocol)) {
      if (page0.protocol === 'https:' && url.protocol === 'http:') url.protocol = 'https:';
      return WEB.test(page0.protocol) || page.trusted ? url : url.href === page.url ? url : undefined;
    }
    return url.protocol === page0.protocol && page.trusted ? url : url.href === page.url ? url : undefined;
  }

  const relayout = new Set();
  function freshen(page) {
    // Pictures arrive in bursts. One new layout can take in several.
    if (relayout.has(page)) return;
    relayout.add(page);
    setTimeout(()=>{ relayout.delete(page); page.version++; change(); },page.painted ? 200 : 0).unref?.();
  }
  function loadImages(page) {
    if (!pictures || page.art || page.imagesStarted) return;
    page.imagesStarted = true;
    const queue = [], signal = page.life.signal;
    walk(page.doc.body,n=>{
      if (n.style?.hidden || n.tag === 'svg') return false;
      if (n.tag !== 'img') return;
      const src = imageSource(n), tiny = v=>v !== undefined && parseInt(v) < 21;
      if (!src || (tiny(n.attrs.width) && tiny(n.attrs.height)) || n.style?.width?.px < 21 && n.style?.width?.px > 0) return;
      const url = part(src,page.base,page);
      if (!url || page.images.has(url.href) || queue.length >= MAX_IMAGES || /\.svg([?#]|$)/i.test(url.pathname) || /^data:image\/svg/i.test(url.href)) return;
      const image = {pending:true};
      page.images.set(url.href,image);
      queue.push([url,image]);
    });
    let bytes = 0;
    async function pull() {
      for (;;) {
        const next = queue.shift();
        if (!next || signal.aborted) return;
        const [url,image] = next;
        try {
          if (bytes > 32e6) throw new Error('Enough pictures');
          const data = page.given?.[url.href] ?? await net.load(url,{signal,accept:'image/png,image/jpeg,image/gif;q=0.9,*/*;q=0.1',from:new URL(page.url),limit:8e6}).then(r=>{ if (r.status >= 400) throw new Error('No picture'); return r.data; });
          bytes += data.length;
          Object.assign(image,await decoder.decode(data,400),{pending:false});
        } catch (error) { image.pending = false; image.error = error.message; }
        if (signal.aborted) return;
        freshen(page);
      }
    }
    for (let i = 0; i < 4; i++) pull();
  }

  // ---- going places -----------------------------------------------------------

  let viewport = [80,24];
  function internal(url) {
    const what = url.slice(6).split(/[?#]/)[0], query = new URLSearchParams(url.split('?')[1]?.split('#')[0]);
    switch (what) {
      case 'home': return pages.home({bookmarks,start});
      case 'help': return pages.help();
      case 'history': return pages.list('History',[...visited].reverse(),'Nothing yet. This list is only kept while the browser is open.');
      case 'bookmarks': {
        const n = parseInt(query.get('remove'));
        if (n >= 0 && bookmarks[n]) { bookmarks = bookmarks.filter((_,i)=>i !== n); saveBookmarks(); }
        return pages.list('Bookmarks',bookmarks,'None yet. Press D on any page to keep it here.',true);
      }
      case 'blank': return '';
      default: return pages.failure(new NetError('No such page',''),url,false);
    }
  }
  function commit(t,page,{replace,reload}) {
    page.life = new AbortController();
    const old = t.history[t.at];
    if (replace && t.at >= 0) {
      old.life?.abort();
      if (reload) { page.scroll = old.scroll; page.fields = new Map(); }
      t.history[t.at] = page;
    } else {
      for (const gone of t.history.splice(t.at+1)) gone.life?.abort();
      t.history.push(page);
      t.at++;
    }
    // Older pages keep their address and scroll position but give up memory.
    t.history.forEach((p,i)=>{
      if (Math.abs(i-t.at) > KEEP && p.doc) { p.life?.abort(); t.history[i] = {url:p.url,title:p.title,scroll:p.scroll,asleep:true}; }
    });
    if (!page.internal && !page.url.startsWith('about:')) {
      if (visited.at(-1)?.url !== page.url) visited.push({url:page.url,title:page.title});
      if (visited.length > 200) visited.shift();
    }
  }

  async function go(address,how = {}) {
    const t = how.tab ?? tab();
    if (!t || closed) return;
    t.loading?.controller.abort();
    const loading = t.loading = {url:address,controller:new AbortController(),got:0,total:0,since:Date.now()};
    const {signal} = loading.controller;
    notice = '';
    change();
    const mine = ()=>t.loading === loading && !closed;
    let page;
    try {
      if (/^about:/i.test(address)) {
        page = build(address,internal(address),{internal:true});
      } else {
        const request = {method:how.method,body:how.body,contentType:how.contentType,from:how.from && WEB.test(new URL(how.from).protocol) ? new URL(how.from) : undefined,signal,
          onProgress(got,total) { loading.got = got; loading.total = total; change(); }};
        let response;
        // One site cannot post a form to another using a person's cookies there.
        request.top = !(how.method === 'POST' && request.from && !sameSite(request.from,new URL(address)));
        try { response = await net.load(address,request); }
        catch (error) {
          if (!how.fallback || signal.aborted || error.message === 'Address not allowed') throw error;
          response = await net.load(how.fallback,{signal,top:true,onProgress:request.onProgress});
        }
        if (!mine()) return;
        if (response.status === 204 || response.status === 205) { t.loading = undefined; change(); return; }
        page = response.status >= 400 && !response.data.length
          ? build(response.url.href,pages.failure(new NetError('Page not available',response.url.host+' answered with error '+response.status+'.'),response.url.href),{internal:true})
          : render(response);
      }
      if (!page.internal && !page.art) await loadSheets(page,signal,viewport);
      else if (!page.art) page.sheets = sheetsOf(page);
      if (!mine()) return;
    } catch (error) {
      if (!mine()) return;
      if (signal.aborted) { t.loading = undefined; change(); return; }
      if (!(error instanceof NetError)) error = new NetError('This page could not be opened',String(error?.message ?? error).slice(0,200));
      page = build(address,pages.failure(error,address,how.method !== 'POST'),{internal:true,failed:true});
      page.sheets = sheetsOf(page);
    }
    t.loading = undefined;
    page.wanted = page.url.split('#')[1];
    commit(t,page,how);
    if (how.scroll !== undefined) { page.scroll = how.scroll; page.wanted = undefined; }
    change();
    const jump = /^\s*([\d.]+)\s*[;,]\s*url\s*=\s*["']?([^"']+)/i.exec(page.refresh ?? '');
    if (jump && +jump[1] <= 5 && (how.hops ?? 0) < 5) {
      const url = link(jump[2],page);
      if (url && url !== page.url) setTimeout(()=>{ if (t.history[t.at] === page && !t.loading && !closed) go(url,{tab:t,replace:true,hops:(how.hops ?? 0)+1}); },jump[1]*1000).unref?.();
    }
  }
  const sheetsOf = page=>{ const out = []; walk(page.doc.root,n=>{ if (n.tag === 'style') out.push({text:n.children[0]?.text ?? '',from:page.url}); }); return out; };

  // An address a page may send you to. Web pages cannot reach about: pages or a
  // host's own scheme with anything that acts, only with a plain visible link.
  function link(href,page) {
    let url;
    try { url = page.url.startsWith('about:') && !/^[a-z][a-z0-9+.-]*:/i.test(href) ? new URL(page.url.split('#')[0]+href) : new URL(href,page.base); } catch { return; }
    if (url.protocol === 'about:' && !page.internal) return;
    return url.href;
  }
  function visit(href,page,how = {}) {
    const url = link(href,page);
    if (!url) return say('That link does not lead anywhere this browser can go.');
    if (url === 'about:save') return api.save();
    const {protocol} = new URL(url);
    if (!OPENS.test(protocol) && !Object.hasOwn(schemes,protocol.slice(0,-1))) {
      if (protocol === 'javascript:') return say('That link runs a script, which this browser never does.');
      if (external?.(url) === true) return;
      return say('Not something this browser opens: '+url.slice(0,200));
    }
    if (how.newTab) return api.newTab(url);
    const here = page.url.split('#')[0];
    if (url.split('#')[0] === here && url.includes('#') && !how.method) {
      // A place on this page. Back returns to where the link was.
      (page.jumps ??= []).push([page.url,page.scroll]);
      page.wanted = url.split('#')[1];
      page.url = url;
      change();
      return;
    }
    return go(url,{from:page.url,...how});
  }

  function submit(button,page) {
    let form = button;
    while (form && form.tag !== 'form') form = form.parent;
    const id = button.attrs.form;
    if (id) walk(page.doc.body,n=>{ if (n.tag === 'form' && n.attrs.id === id) form = n; });
    if (!form) return say('That button only works with scripts.');
    const data = [];
    walk(page.doc.body,n=>{
      if (!['input','select','textarea','button'].includes(n.tag) || n.attrs.disabled !== undefined || !n.attrs.name) return;
      let owner = n.parent;
      while (owner && owner.tag !== 'form') owner = owner.parent;
      if (n.attrs.form ? n.attrs.form !== form.attrs.id : owner !== form) return;
      const type = n.tag === 'input' ? (n.attrs.type ?? 'text').toLowerCase() : n.tag, state = page.fields.get(n) ?? {}, {name} = n.attrs;
      if (type === 'checkbox' || type === 'radio') { if (state.checked ?? n.attrs.checked !== undefined) data.push([name,n.attrs.value ?? 'on']); }
      else if (n.tag === 'select') { const list = selectOptions(n), at = state.value ?? Math.max(0,list.findIndex(o=>o.node.attrs.selected !== undefined)); if (list[at] && !list[at].disabled) data.push([name,list[at].value]); }
      else if (n.tag === 'button' || ['submit','image','button','reset'].includes(type)) { if (n === button && type !== 'reset') { if (type === 'image') data.push([name+'.x','1'],[name+'.y','1']); else data.push([name,n.attrs.value ?? '']); } }
      else if (type !== 'file') data.push([name,(state.value ?? (n.tag === 'textarea' ? textContent(n) : n.attrs.value ?? '')).replace(/\r?\n/g,'\r\n')]);
    });
    const action = button.attrs.formaction ?? form.attrs.action, method = (button.attrs.formmethod ?? form.attrs.method ?? 'get').toUpperCase();
    if (page.internal && action === 'about:go') return api.open(data.find(d=>d[0] === 'q')?.[1] ?? '');
    let url;
    try { url = action ? new URL(action,page.base) : new URL(page.url); } catch { return say('This form does not lead anywhere.'); }
    if (url.protocol !== new URL(page.url).protocol && !WEB.test(url.protocol)) return say('This form does not lead anywhere this browser can go.');
    if (form.attrs['data-gemini'] !== undefined && url.protocol === 'gemini:') { url.search = '?'+encodeURIComponent(data[0]?.[1] ?? ''); return go(url.href); }
    if (method !== 'POST') { url.search = new URLSearchParams(data).toString(); return go(url.href,{from:page.url}); }
    if (/multipart/i.test(form.attrs.enctype ?? '')) {
      const edge = '----carrier'+Math.random().toString(36).slice(2)+Date.now().toString(36), clean = s=>s.replace(/[\r\n"]/g,c=>encodeURIComponent(c));
      return go(url.href,{method:'POST',from:page.url,contentType:'multipart/form-data; boundary='+edge,body:data.map(([k,v])=>'--'+edge+'\r\nContent-Disposition: form-data; name="'+clean(k)+'"\r\n\r\n'+v+'\r\n').join('')+'--'+edge+'--\r\n'});
    }
    return go(url.href,{method:'POST',from:page.url,contentType:'application/x-www-form-urlencoded',body:new URLSearchParams(data).toString()});
  }

  function arrange(p,width,height) {
    if (p.art) { p.laid = p.art; return p.art; }
    const key = [width,p.version,mode,pictures].join();
    if (p.laidKey !== key) {
      const old = p.laid, media = env(width,height), author = mode === 'page' || p.internal;
      const styleKey = [width,author].join();
      if (p.styleKey !== styleKey) {
        if (p.parsedFor !== width) { p.parsed = p.sheets.map(s=>parseCSS(s.text,media)); p.parsedFor = width; }
        computeStyles(p.doc,p.parsed,media,{author});
        p.styleKey = styleKey;
      }
      const resolve = src=>part(src,p.base,p)?.href;
      // Remember which block was at the top, so a new layout stays put.
      let hold;
      if (old && p.scroll > 0) for (const m of old.marks) if (m.y <= p.scroll && (!hold || m.y >= hold.y)) hold = m;
      p.laid = layoutPage(p.doc,{width,env:media,images:p.images,fields:p.fields,encoding,blocks,resolve,maxRows:Math.max(8,Math.min(60,height-2)),
        theme:author ? undefined : dark,from:mode === 'reader' && !p.internal ? article(p.doc) : undefined});
      p.laidKey = key;
      if (hold) {
        const now = p.laid.marks.find(m=>m.node === hold.node);
        if (now) p.scroll += now.y-hold.y;
      }
      loadImages(p);
      // Pictures reserve their space on the next pass.
      if (!p.painted && p.images.size) { p.version++; p.painted = true; return arrange(p,width,height); }
      p.painted = true;
    }
    if (p.wanted !== undefined) {
      let id = p.wanted;
      try { id = decodeURIComponent(id); } catch { /* use it as written */ }
      const y = p.laid.anchors.get(id) ?? p.laid.anchors.get(p.wanted);
      if (y !== undefined) p.scroll = y; else if (id === '' || id === 'top') p.scroll = 0;
      p.wanted = undefined;
    }
    p.scroll = Math.max(0,Math.min(p.scroll,p.laid.height-height));
    p.left = Math.max(0,Math.min(p.left,p.laid.width-width));
    return p.laid;
  }

  const api = {
    net,
    get tabs() { return tabs.map((t,i)=>({title:t.history[t.at]?.title ?? 'New tab',active:i === current,loading:!!t.loading})); },
    get index() { return current; },
    get page() { return entry(); },
    get loading() { return tab()?.loading; },
    get notice() { return notice; },
    get mode() { return mode; },
    get pictures() { return pictures; },
    get canGoBack() { return tab()?.at > 0 || !!entry()?.jumps?.length; },
    get canGoForward() { return tab() && tab().at < tab().history.length-1; },
    get bookmarked() { return bookmarks.some(b=>b.url === entry()?.url); },
    say,
    open(text,how) {
      const target = readAddress(text,search,Object.keys(schemes));
      if (target) return go(target.url,{fallback:target.fallback,...how});
    },
    visit:(href,how)=>visit(href,entry(),how),
    newTab(url = home) {
      if (tabs.length >= 12) return say('Twelve tabs is the limit. Close one first.');
      tabs.splice(current+(tabs.length ? 1 : 0),0,{id:++serial,history:[],at:-1});
      if (tabs.length > 1) current++;
      return go(url);
    },
    closeTab(i = current) {
      const [t] = tabs.splice(i,1);
      t?.loading?.controller.abort();
      for (const p of t?.history ?? []) p.life?.abort();
      if (current > i || current >= tabs.length) current = Math.max(0,current-1);
      notice = '';
      change();
      return tabs.length;
    },
    select(i) { if (tabs.length) { current = (i+tabs.length)%tabs.length; notice = ''; change(); } },
    move(step) {
      const jump = step < 0 && entry()?.jumps?.pop();
      if (jump) { [entry().url,entry().scroll] = jump; change(); return; }
      const t = tab(), next = t && t.at+step;
      if (!t || next < 0 || next >= t.history.length) return say(step < 0 ? 'This is the first page in this tab.' : 'This is the newest page in this tab.');
      t.loading?.controller.abort();
      t.loading = undefined;
      t.at = next;
      notice = '';
      const page = entry();
      if (page.asleep) return go(page.url,{replace:true,scroll:page.scroll});
      change();
    },
    reload() { const p = entry(); if (p) return go(p.url,{replace:true,reload:true}); },
    stop() {
      const t = tab();
      if (!t?.loading) return false;
      t.loading.controller.abort();
      t.loading = undefined;
      say('Stopped.');
      return true;
    },
    cycleMode(next) { mode = mode === next ? 'page' : next; const p = entry(); if (p) { p.version++; p.scroll = 0; } change(); },
    togglePictures() {
      pictures = !pictures;
      const p = entry();
      if (p) { p.version++; if (!pictures) { p.imagesStarted = false; p.images = new Map(); } }
      say(pictures ? 'Pictures are on.' : 'Pictures are off.');
    },
    bookmark() {
      const p = entry();
      if (!p || p.internal) return say('This page cannot be bookmarked.');
      const had = bookmarks.some(b=>b.url === p.url);
      bookmarks = had ? bookmarks.filter(b=>b.url !== p.url) : [...bookmarks,{url:p.url,title:p.title.slice(0,200)}].slice(-500);
      say(had ? 'Bookmark removed.' : 'Bookmarked. Press L to see them all.');
      saveBookmarks();
    },
    viewSource() {
      const p = entry();
      if (!p || p.art) return say('There is no source to show.');
      const page = build(p.url,pages.plain('Source of '+p.title,p.source.slice(0,1.5e6)),{internal:true});
      page.sheets = sheetsOf(page);
      commit(tab(),page,{});
      change();
    },
    async save() {
      const file = entry()?.download;
      if (!file) return say('There is no file here to save.');
      if (!save) return say('Saving files is turned off here.');
      try { say('Saved as '+await save(file.name,file.data)+'.'); } catch { say('The file could not be saved.'); }
    },
    submit:node=>submit(node,entry()),

    /** Lay out the current page for a viewport. Cached until something changes. */
    layout(width,height) {
      viewport = [width,height];
      const p = entry();
      if (!p) return;
      try { return arrange(p,width,height); }
      catch (error) {
        // One bad page must not take the browser, or the caller, down with it.
        if (p.failed) throw error;
        const page = build(p.url,pages.failure(new NetError('This page could not be drawn',String(error?.message ?? error).slice(0,200)),p.url),{internal:true,failed:true});
        page.sheets = sheetsOf(page);
        commit(tab(),page,{replace:true});
        return arrange(page,width,height);
      }
    },
    touch() { const p = entry(); if (p) { p.version++; change(); } },
    close() {
      closed = true;
      for (const t of tabs) { t.loading?.controller.abort(); for (const p of t.history) p.life?.abort(); }
      decoder.close();
      if (!options.net) net.close();
    },
  };
  return api;
}

/** Every match on a laid out page as {x,y,w}. */
export function findText(layout,query) {
  const out = [], want = query.toLowerCase();
  if (!want) return out;
  for (let y = 0; y < layout.height && out.length < 2000; y++) {
    const row = layout.rows[y];
    let text = '';
    const cols = [];
    row.ch.forEach((ch,x)=>{ for (let i = 0; i < ch.length; i++) cols.push(x); const low = ch.toLowerCase(); text += low.length === ch.length ? low : ch; });
    for (let i = text.indexOf(want); i >= 0; i = text.indexOf(want,i+want.length)) out.push({x:cols[i],y,w:cols[i+want.length-1]-cols[i]+1});
  }
  return out;
}
