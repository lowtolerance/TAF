const $ = id => document.getElementById(id);
const icons = {
  keyboard:'M4 5h16q2 0 2 2v10q0 2-2 2H4q-2 0-2-2V7q0-2 2-2 M6 9h.2M10 9h.2M14 9h.2M18 9h.2M6 12h.2M10 12h.2M14 12h.2M18 12h.2M8 15h8',
  terminal:'M4 5l7 7-7 7M13 19h7', down:'M6 9l6 6 6-6', grid:'M3 3h18v18H3zM3 12h18M12 3v18',
  restart:'M3 11a9 9 0 1 1 2 7M3 4v7h7',
  camera:'M3 7h4l2-3h6l2 3h4v13H3z M16 13a4 4 0 1 1-8 0 4 4 0 1 1 8 0',
  expand:'M3 9V3h6M15 3h6v6M21 15v6h-6M3 15v6h6',
  shrink:'M9 3v6H3M21 9h-6V3M15 21v-6h6M3 15h6v6',
  sunset:'M2 17h20M5 21h14M6 17a6 6 0 1 1 12 0M12 3v3M4 8l2 2M20 8l-2 2',
  radio:'M5 4a11 11 0 0 0 0 16M19 4a11 11 0 0 1 0 16M8 7a7 7 0 0 0 0 10M16 7a7 7 0 0 1 0 10M14 12a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
  book:'M6 3h13v18H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2M4 19a2 2 0 0 1 2-2h13M8 8h7M8 12h4',
  check:'M20 12v8H4V4h12M8 11l4 4 9-10', code:'M8 6l-6 6 6 6M16 6l6 6-6 6M14 3l-4 18',
  close:'M6 6l12 12M18 6L6 18',
};
function icon(name) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns,'svg'), path = document.createElementNS(ns,'path');
  for (const [key,val] of Object.entries({viewBox:'0 0 24 24',fill:'none',stroke:'currentColor',
    'stroke-width':1.85,'stroke-linecap':'round','stroke-linejoin':'round','aria-hidden':'true'}))
    svg.setAttribute(key,val);
  path.setAttribute('d',icons[name]);
  svg.append(path);
  return svg;
}
for (const el of document.querySelectorAll('[data-icon]')) el.append(icon(el.dataset.icon));

const canvas = $('screen'), ctx = canvas.getContext('2d',{alpha:false});
const palette = ['#070811','#dc535c','#45ca79','#e8ae60','#5664d9','#bd6ed3','#28acbb','#d2d5e2',
  '#80849b','#ff7777','#6befab','#ffe98c','#8e96ff','#ef9dea','#6bf1f9','#ffffff'];
const channel = [0,95,135,175,215,255];
for (let i=16; i<256; i++) {
  const j = i-16, v = 8 + 10*(i-232);
  palette.push('rgb('+(i<232 ? [channel[Math.floor(j/36)],channel[Math.floor(j/6)%6],channel[j%6]] : [v,v,v])+')');
}
const color = (n,base) => n < 0 ? base : n < 256 ? palette[n] : '#'+(n&0xffffff).toString(16).padStart(6,'0');
let frame, blink = true;

// A font's line glyphs can leave gaps when its aspect ratio differs from
// the grid. Draw TAF's border sets all the way to the adjoining cell.
const borders = new Map();
for (const [kind,set] of Object.entries({
  single:'┌┐└┘─│', double:'╔╗╚╝═║', heavy:'┏┓┗┛━┃', round:'╭╮╰╯',
})) [...set].forEach((glyph,index) => borders.set(glyph,{kind,index}));

function border({kind,index},x,y,w,h,scale) {
  const weight = Math.max(1,Math.round(scale*(kind === 'heavy' ? 2 : 1)));
  const cx = x+Math.round((w-weight)/2)+weight/2, cy = y+Math.round((h-weight)/2)+weight/2;
  const right = index%2 === 0, bottom = index < 2;
  ctx.lineWidth = weight;
  ctx.strokeStyle = ctx.fillStyle;
  ctx.beginPath();
  for (const offset of kind === 'double' ? [-weight,weight] : [0]) {
    if (index === 4) {
      ctx.moveTo(x,cy+offset);
      ctx.lineTo(x+w,cy+offset);
    } else if (index === 5) {
      ctx.moveTo(cx+offset,y);
      ctx.lineTo(cx+offset,y+h);
    } else {
      const a = cx+(right ? offset : -offset), b = cy+(bottom ? offset : -offset);
      ctx.moveTo(right ? x+w : x,b);
      if (kind === 'round') ctx.quadraticCurveTo(a,b,a,b+(bottom ? 1 : -1)*w/2);
      else ctx.lineTo(a,b);
      ctx.lineTo(a,bottom ? y+h : y);
    }
  }
  ctx.stroke();
}

// Lay out cells in device pixels so adjoining blocks share exact boundaries.
// Text stays data, even for a cell containing HTML or an escape character.
function paint() {
  if (!frame) return;
  const {cols,rows,ch,styles,cursor} = frame;
  const dpr = window.devicePixelRatio || 1;
  const width = Math.round(canvas.clientWidth*dpr), height = Math.round(canvas.clientHeight*dpr);
  if (!width || !height) return;
  if (width !== canvas.width || height !== canvas.height) { canvas.width=width; canvas.height=height; }
  const cw = width/cols, rh = height/rows;
  const size = Math.max(1,Math.min(cw*1.63,rh*0.86));
  const fonts = Array.from({length:8},(_,i) => (i&1 ? 'bold ' : '')+(i&4 ? 'italic ' : '')+
    size+'px "DejaVu Sans Mono", Consolas, monospace');
  ctx.textBaseline='middle';
  ctx.textAlign='center';
  let run = 0, fg, bg, attr;
  for (let i=0; i<ch.length; i++) {
    if (styles[run]?.[0] === i) {
      const [,f,b,a] = styles[run++];
      attr = a;
      fg = color(f,'#e4e4f1'); bg = color(b,'#0e0f1a');
      if (attr&32) [fg,bg] = [bg,fg];
    }
    const glyph = ch[i];
    if (!glyph) continue;
    const col = i%cols, row = Math.floor(i/cols), x = Math.round(col*cw), y = Math.round(row*rh);
    const w = Math.round((col+(ch[i+1] === '' ? 2 : 1))*cw)-x;
    const h = Math.round((row+1)*rh)-y;
    ctx.fillStyle = bg;
    ctx.fillRect(x,y,w,h);
    if (attr&16 && !blink) continue;
    ctx.fillStyle = fg;
    if (attr&2) ctx.globalAlpha = 0.54;
    if ('▀▄█'.includes(glyph)) {
      const mid = Math.round(h/2);
      ctx.fillRect(x,glyph === '▄' ? y+mid : y,w,glyph === '▀' ? mid : glyph === '▄' ? h-mid : h);
    } else if (glyph === '▌' || glyph === '▐') {
      const mid = Math.round(w/2);
      ctx.fillRect(glyph === '▌' ? x : x+mid,y,glyph === '▌' ? mid : w-mid,h);
    } else if (borders.has(glyph)) {
      border(borders.get(glyph),x,y,w,h,Math.min(cw/6,rh/10,dpr));
    } else if (glyph !== ' ') {
      ctx.font = fonts[attr&7];
      ctx.fillText(glyph,x+w/2,y+h/2+size*0.04,w);
    }
    if (attr&8) ctx.fillRect(x,y+h-2,w,Math.max(1,dpr));
    ctx.globalAlpha=1;
  }
  if (cursor.visible && blink) {
    ctx.fillStyle = '#fff';
    ctx.fillRect(Math.round(cursor.x*cw),Math.round((cursor.y+1)*rh)-3*dpr,Math.ceil(cw),3*dpr);
  }
}
setInterval(() => {
  if (frame?.cursor.visible || frame?.styles.some(style => style[3]&16)) { blink = !blink; paint(); }
},520);

const shortcuts = {
  sunset:[['←','left','Previous'],['→','right','Next'],['Space',' ','Pause / play'],['H','h','Toggle info'],['Q','q','Quit']],
  radio:[['↑','up','Previous'],['↓','down','Next'],['Enter','enter','Listen / save'],['Esc','escape','Back'],['Q','q','Quit']],
  book:[['↑','up'],['↓','down'],['←','left'],['→','right'],['Space',' ','Sort'],['N','n','New'],['Enter','enter','Edit'],['Tab','tab'],['Ctrl+S','ctrl-s','Save'],['F2','f2'],['Esc','escape']],
  check:[['↑','up'],['↓','down'],['←','left'],['→','right'],['Tab','tab','Focus'],['Space',' '],['Enter','enter','Select'],['Esc','escape','Back']],
  gallery:[['↑','up'],['↓','down'],['←','left'],['→','right'],['Enter','enter','Play'],['Space',' ','Pause'],['S','s','Source'],['Esc','escape','Back']],
  code:[['↑','up'],['↓','down'],['←','left'],['→','right'],['Tab','tab','Focus'],['Space',' '],['Enter','enter','Select'],['Esc','escape','Back']],
};
let config, current = 0, connection, session, dimensions, pending = Promise.resolve();
function state(mode,message) {
  if ($('state').dataset.mode === mode && $('status').textContent === message) return;
  $('state').dataset.mode = mode;
  $('status').textContent = message;
}
function show(title,detail,mode) {
  $('notice').hidden=false;
  $('headline').textContent=title;
  $('detail').textContent=detail;
  $('retry').hidden=mode === 'waiting';
  state(mode,title);
}

function input(data) {
  const active = session;
  if (!active) return;
  pending = pending.then(async () => {
    if (active !== session) return;
    const response = await fetch('/input',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({...active,...data})});
    if (!response.ok && response.status !== 409) throw new Error('Input failed');
  }).catch(() => state('error','Input interrupted'));
}
function key(name) {
  if (name.startsWith('ctrl-')) return {name:name.slice(5),ctrl:true};
  return [...name].length === 1 ? {name:'char',ch:name} : {name};
}
function controls(app) {
  const box = $('controls');
  box.replaceChildren();
  const layout = app.path.includes('tinycode/') ? 'gallery' : app.icon;
  for (const [label,name,hint] of shortcuts[layout]) {
    const button = document.createElement('button'), kbd = document.createElement('kbd');
    kbd.textContent = label;
    button.append(kbd);
    if (hint) {
      const description = document.createElement('span');
      description.textContent = hint;
      if (['left','right','up','down'].includes(name)) {
        description.className = 'direction';
        button.setAttribute('aria-label',hint);
      }
      button.append(description);
    }
    button.onclick = () => { input({type:'keys',keys:[key(name)]}); canvas.focus({preventScroll:true}); };
    box.append(button);
  }
  if (matchMedia('(pointer: coarse)').matches) {
    const type = document.createElement('button');
    type.append(icon('keyboard'),'Type');
    type.onclick = () => $('mobile').focus();
    box.append(type);
  }
}

function size() {
  if ($('size').value === 'fit') return {
    cols:Math.max(20,Math.min(180,Math.floor(canvas.clientWidth/10))),
    rows:Math.max(8,Math.min(60,Math.floor(canvas.clientHeight/19))),
  };
  const [cols,rows] = $('size').value.split('x').map(Number);
  return {cols,rows};
}

function start() {
  connection?.close();
  session = frame = undefined;
  const app = config.apps[current];
  if (window.innerWidth < 600 && !$('size').dataset.manual)
    $('size').value = app.path.includes('tinycode/') ? '72x24' : '56x20';
  $('filename').textContent = app.path;
  $('capture').disabled = true;
  document.querySelectorAll('#apps button').forEach((el,i) => el.setAttribute('aria-pressed',String(current===i)));
  controls(app);
  dimensions = size();
  const query = new URLSearchParams({app:current,...dimensions});
  show('Starting app','', 'waiting');
  const source = connection = new EventSource('/events?'+query);
  source.onerror = () => {
    if (source !== connection) return;
    session = undefined;
    if (source.readyState === EventSource.CLOSED) show('Preview unavailable','Restart the app to reconnect.','error');
    else show('Reconnecting','Waiting for the development server.','waiting');
  };
  source.onmessage = e => {
    if (source !== connection) return;
    const data = JSON.parse(e.data);
    if (data.type === 'ready') {
      session = {id:data.id,generation:data.generation};
      show('Starting app','', 'waiting');
      canvas.focus({preventScroll:true});
    } else if (data.type === 'frame') {
      if (data.cols !== dimensions.cols || data.rows !== dimensions.rows) {
        input({type:'resize',...dimensions});
        return;
      }
      $('notice').hidden = true;
      $('capture').disabled = false;
      frame = data;
      const lines = [];
      for (let i = 0; i < data.ch.length; i += data.cols)
        lines.push(data.ch.slice(i,i+data.cols).join('').trimEnd());
      const text = lines.join('\n');
      if (canvas.textContent !== text) canvas.textContent = text;
      blink = true;
      paint();
      state('running',data.cols+' × '+data.rows+' cells');
    } else if (data.type === 'failure') {
      session = undefined;
      show('App error',data.message,'error');
    } else if (data.type === 'exit') {
      session = undefined;
      show('Session ended','Restart to open a fresh session.','ended');
    }
  };
}
function resize() {
  if (!config) return;
  const next = size();
  if (next.cols !== dimensions.cols || next.rows !== dimensions.rows) {
    dimensions = next;
    input({type:'resize',...next});
  }
  paint();
}
new ResizeObserver(resize).observe(canvas);
$('size').onchange = () => { $('size').dataset.manual = '1'; resize(); canvas.focus({preventScroll:true}); };
$('restart').onclick = $('retry').onclick = () => start();
$('expand').onclick = () => {
  const large = $('panel').classList.toggle('expanded');
  const button = $('expand');
  button.replaceChildren(icon(large?'shrink':'expand'));
  button.title = large ? 'Restore preview' : 'Expand preview';
  button.setAttribute('aria-label',button.title);
  canvas.focus({preventScroll:true});
};
$('capture').onclick = () => {
  const link = document.createElement('a');
  link.download = config.apps[current].name+'-'+frame.cols+'x'+frame.rows+'.png';
  link.href = canvas.toDataURL('image/png');
  link.click();
  canvas.focus({preventScroll:true});
};
$('help').onclick = () => $('shortcuts').showModal();
$('shortcuts').onclose = () => canvas.focus({preventScroll:true});
const codes = {ArrowLeft:'left',ArrowRight:'right',ArrowDown:'down',ArrowUp:'up',Enter:'enter',
  Escape:'escape',Tab:'tab',Backspace:'backspace',Delete:'delete',Insert:'insert',Home:'home',
  End:'end',PageDown:'pagedown',PageUp:'pageup'};
document.addEventListener('keydown',event => {
  if ($('shortcuts').open || event.isComposing || event.metaKey || event.altKey) return;
  const k = event.key, lower = k.toLowerCase();
  if (event.ctrlKey && event.shiftKey && ['r','f'].includes(lower)) {
    event.preventDefault();
    $(lower==='r'?'restart':'expand').click();
    return;
  }
  if (event.target !== canvas && event.target !== $('mobile')) return;
  if (k === 'Escape' && event.shiftKey) {
    event.preventDefault();
    $('restart').focus();
    return;
  }
  let name = codes[k] ?? (/^F([1-9]|1[0-2])$/.test(k) ? lower : undefined);
  if (name === 'tab' && event.shiftKey) name='backtab';
  if (event.ctrlKey && /^[a-z]$/.test(lower)) name = 'ctrl-'+lower;
  if (!name && [...k].length === 1) name = k;
  if (name) {
    event.preventDefault();
    input({type:'keys',keys:[key(name)]});
  }
});
$('mobile').oninput = e => {
  if (e.isComposing) return;
  const raw = $('mobile').value;
  $('mobile').value='';
  const keys = [...raw].filter(ch => !/[\x00-\x1f\x7f-\x9f]/.test(ch)).slice(0,128).map(key);
  if (keys.length) input({type:'keys',keys});
};

try {
  config = await (await fetch('/config')).json();
  $('version').textContent = 'v'+config.version;
  $('watch').hidden = !config.watch;
  config.apps.forEach((app,i) => {
    const tab = document.createElement('button');
    tab.append(icon(app.icon),app.name);
    tab.onclick = () => { if (current!==i) { current = i; start(); } else canvas.focus(); };
    $('apps').append(tab);
  });
  start();
} catch (error) {
  show('Failed to load preview',error.message,'error');
}
