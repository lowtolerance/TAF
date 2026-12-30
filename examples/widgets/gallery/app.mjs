import {widgets, demos, docs} from 'examples-data';
import {mount} from './host.mjs';

const $ = s => document.querySelector(s);
const labels = {up:'↑', down:'↓', left:'←', right:'→', tab:'Tab', enter:'Enter', space:'Space', backspace:'⌫'};
const terminal = $('#terminal');
let current, view, host, generation = 0, target = 'all', timer;
const categories = ['Controls','Feedback','Lists','Navigation'];
function element(type, text) {
  const el = document.createElement(type);
  el.textContent = text;
  return el;
}
function notice(text) {
  $('#notice').textContent = text;
  clearTimeout(timer);
  timer = setTimeout(() => $('#notice').textContent = '', 2200);
}
async function copy(value) {
  try {
    await navigator.clipboard.writeText(value);
    notice('Copied to clipboard');
  } catch {
    $('textarea').value = value;
    $('dialog').showModal();
    $('textarea').select();
  }
}
$('dialog button').onclick = () => $('dialog').close();
function list() {
  const box = $('#list');
  const query = $('#query').value.toLowerCase().trim();
  box.replaceChildren();
  for (const group of categories) {
    const rows = widgets.filter(w => w.category === group && (target === 'all' || w.target === target) &&
      [w.id,w.name,w.symbol,w.summary,w.category,w.target,w.source].join(' ').toLowerCase().includes(query));
    if (!rows.length) continue;
    box.append(element('h2', group));
    for (const w of rows) {
      const a = element('a', w.name);
      a.href = '#' + w.id;
      a.title = w.symbol ? 'Desktop' : 'Portable';
      if (w === current) a.setAttribute('aria-current', 'page');
      if (!w.symbol) a.append(element('small','S3'));
      a.onclick = () => {
        browse(false);
        if (w === current) reset();
      };
      box.append(a);
    }
  }
  if (!box.childElementCount) box.append(element('p','No matches. Try a different term or target.'));
}
function browse(state) {
  $('aside').classList.toggle('open', state);
  $('#browse').setAttribute('aria-expanded', state);
  if (state) $('#query').focus();
}
$('#browse').onclick = () => browse(!$('aside').classList.contains('open'));
$('#query').oninput = list;
for (const button of $('#targets').children) button.onclick = () => {
  target = button.dataset.target;
  for (const b of $('#targets').children) b.setAttribute('aria-pressed', b === button);
  list();
};
// Highlight only text from the checked-in demos. Code never becomes markup.
function showCode(key) {
  view = key;
  const source = current[key];
  const block = $('#code');
  block.replaceChildren();
  const pattern = /\/\/[^\n]*|'[^'\n]*'|"[^"\n]*"|`[^`]*`|\b(?:import|from|export|default|function|return|const|let|if|else|true|false)\b|<\/?[A-Za-z]+/g;
  let start = 0;
  for (const match of source.matchAll(pattern)) {
    const s = match[0];
    block.append(source.slice(start,match.index), element(s[0] === '/' ? 'i' :
      s[0] === '<' ? 'span' : /['"`]/.test(s[0]) ? 'em' : 'b', s));
    start = match.index + s.length;
  }
  block.append(source.slice(start));
  $('pre').scrollTo(0,0);
  for (const b of $('#views').children) b.setAttribute('aria-pressed', b.dataset.key === key);
  $('#copy').textContent = key === 'component' ? 'Copy component' : key === 'usage' ? 'Copy usage' : 'Copy JSX';
  const js = key === 'usage';
  $('#download').textContent = js ? '↓ Widget .js' : '↓ Full .jsx';
  $('#download').download = current.id + (js ? '.js' : '.jsx');
  $('#download').href = 'data:text/plain;charset=utf-8,' + encodeURIComponent(js ? current.js : current.source);
}
function reset() {
  generation++;
  $('#play').disabled = false;
  $('#type').value = '';
  host?.stop();
  host = mount(demos[current.id],terminal,error => {
    if (error) { notice('Preview unavailable'); console.error(error); return; }
    terminal.blur();
    reset();
  });
}
const wait = ms => new Promise(r => setTimeout(r,ms));
$('#play').onclick = async () => {
  reset();
  const task = generation;
  $('#play').disabled = true;
  for (const key of current.keys) {
    await wait(340);
    if (task !== generation) return;
    host.key(key);
  }
  $('#play').disabled = false;
};
function cancelPlayback() {
  generation++;
  $('#play').disabled = false;
}
function press(key) { cancelPlayback(); host.key(key); }
$('#reset').onclick = reset;
terminal.onkeydown = event => {
  if (event.ctrlKey || event.altKey || event.metaKey) return;
  const key = event.key.toLowerCase().replace(/^arrow/,'');
  if (key === 'escape') terminal.blur();
  if (event.shiftKey && key === 'tab') return;
  if (!(key in labels) && key !== 'escape' && event.key.length !== 1) return;
  event.preventDefault();
  press(event.key.length === 1 ? event.key : key);
};
terminal.onclick = e => {
  const r = terminal.getBoundingClientRect();
  terminal.focus({preventScroll:true});
  cancelPlayback();
  host.tap(Math.floor(40*(e.clientX-r.left)/r.width), Math.floor(15*(e.clientY-r.top)/r.height));
};
$('#send').onclick = () => {
  const value = $('#type').value;
  reset();
  for (const c of value.slice(0,48)) press(c);
};
$('#type').onkeydown = e => { if (e.key === 'Enter') $('#send').click(); };
$('#copy').onclick = () => copy(current[view]);
$('#install button').onclick = () => copy($('#install code').textContent);
$('#share').onclick = () => copy(docs + '/README.md#' + current.anchor);
function select() {
  current = widgets.find(w => w.id === location.hash.slice(1)) ?? widgets.find(w => w.id === 'gain-meter');
  const {id, name, symbol, category, summary, tip, keys, path} = current;
  document.title = name + ' · TAF widgets';
  $('#path').textContent = category + '  /  ' + (symbol ? 'Desktop' : 'Portable');
  $('#title').textContent = name;
  $('#summary').textContent = summary;
  $('#filename').textContent = id + '.jsx';
  $('#source').href = docs + '/' + path;
  $('#platform').textContent = symbol ? 'Import into a TAF view' : 'Compile for desktop and S3';
  $('#info').textContent = symbol ?
    'Save the full JSX file in src/widgets. The TAF starter uses .js in imports and compiles the matching .jsx file.' :
    'From the TAF checkout, copy the panel into examples/portable with this command. Then run npm run build:portable.';
  $('#install code').textContent = symbol ? "import { " + symbol + " } from './widgets/" + id + ".js';" :
    'node examples/widgets/get.mjs ' + id + ' examples/portable';
  $('#tip').textContent = tip;
  $('#package').hidden = !symbol;
  if (symbol) {
    $('#package-import').textContent = "import { " + symbol + " } from 'taf-widget-kit/" + id + "';";
    $('#package button').onclick = () => copy($('#package-import').textContent);
  }
  $('#typing').hidden = id !== 'filter-list';
  $('#keys').replaceChildren();
  for (const key of ['left','up','down','right','tab','enter', ...(keys.includes('space') ? ['space'] : [])]) {
    const b = element('button',labels[key]);
    b.setAttribute('aria-label', key);
    b.onclick = () => press(key);
    $('#keys').append(b);
  }
  $('#sequence').textContent = keys.map(k => labels[k] || k).join(' · ');
  $('#views').replaceChildren();
  for (const [key,label] of [['component','Component'],['usage','Usage'],['source','Full JSX']]) {
    if (!current[key]) continue;
    const b = element('button',label);
    b.dataset.key = key;
    b.onclick = () => showCode(key);
    $('#views').append(b);
  }
  showCode(symbol ? 'component' : 'source');
  list();
  reset();
  window.scrollTo(0,0);
}
window.onhashchange = select;
document.addEventListener('keydown',e => { if (e.key === 'Escape') browse(false); });
$('#app').hidden = false;
select();
$('#fallback').hidden = true;
