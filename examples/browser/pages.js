// Pages the browser writes itself. They are ordinary HTML and go through the
// same engine as everything else.
import {escapeHTML as e} from './engine/html.js';

const STYLE = `<style>
body{background:#0d1119;color:#c8d3e6;margin:0 16px} a{color:#6fd3ff} h1{color:#ffb454} h2{color:#ffb454;font-size:16px;margin:16px 0 0}
.dim,p.dim{color:#7f8ca3} table{margin:0} td{padding:0 16px 0 0} td.k{color:#ffb454;white-space:nowrap} ul{list-style:none;padding-left:0;margin:0}
.logo{color:#ffb454;margin:0} .logo b{color:#6fd3ff} .tag{color:#7f8ca3;margin:0 0 16px} form{margin:16px 0}
.cols{display:flex;flex-wrap:wrap;column-gap:32px} .cols div{min-width:200px}
</style>`;
const page = (title,body)=>'<!doctype html><title>'+e(title)+'</title>'+STYLE+body;

const LOGO = `▄▀▀▀ ▄▀▀▄ █▀▀▄ █▀▀▄ ▀█▀ █▀▀▀ █▀▀▄
█    █▀▀█ █▀█▀ █▀█▀  █  █▀▀  █▀█▀
 ▀▀▀ ▀  ▀ ▀  ▀ ▀  ▀ ▀▀▀ ▀▀▀▀ ▀  ▀`;

export const places = [
  ['Reading',[['https://text.npr.org/','NPR, text edition'],['https://lite.cnn.com/','CNN Lite'],['https://news.ycombinator.com/','Hacker News'],['https://en.wikipedia.org/','Wikipedia']]],
  ['The old web',[['http://info.cern.ch/','The first website'],['http://www.textfiles.com/','textfiles.com'],['https://16colo.rs/','16colo.rs artpacks'],['https://wiby.me/','Wiby, small-site search']]],
  ['Off the web',[['gopher://gopher.floodgap.com/','Floodgap Gopher'],['gopher://sdf.org/','SDF Gopher'],['gemini://geminiprotocol.net/','Project Gemini']]],
];

export function home({bookmarks,start = places}) {
  const list = items=>'<ul>'+items.map(([href,name])=>'<li><a href="'+e(href)+'">'+e(name)+'</a>').join('')+'</ul>';
  return page('Carrier','<pre class=logo>\n\n'+LOGO+'</pre><p class=tag>A web browser made of text.</p>'
    +'<form action="about:go"><input name=q size=44 autofocus placeholder="Search or type an address"> <button>Go</button></form>'
    +'<div class=cols>'+(bookmarks.length ? '<div><h2>Bookmarks</h2>'+list(bookmarks.slice(0,12).map(b=>[b.url,b.title]))+'</div>' : '')
    +start.map(([name,items])=>'<div><h2>'+e(name)+'</h2>'+list(items)+'</div>').join('')+'</div>'
    +'<p class=dim>Tab picks a link, Enter opens it. Press ? for all the keys.');
}

export const keys = [
  ['Moving',[['Up, Down','Scroll a line'],['Space, PgDn','Next screen'],['B, PgUp','Previous screen'],['Home, End','Top, bottom'],['Left, Right','Scroll a wide page sideways']]],
  ['Links and forms',[['Tab, Shift+Tab','Next or previous link or field'],['Enter','Open it, or edit the field'],['F','Label every link, then type a label'],['Esc','Stop loading, or leave a field']]],
  ['Going places',[['G','Type an address or a search'],['Backspace','Back'],['+','Forward'],['R','Reload'],['H','Home']]],
  ['Tabs',[['T','New tab'],['W','Close tab'],['[ and ]','Previous or next tab'],['O','Open the selected link in a new tab']]],
  ['This page',[['/','Find. N for next, P for previous'],['D','Bookmark it, or remove the bookmark'],['L','All bookmarks'],['Y','History of this visit'],['V','Reader view'],['C','Page colors, or plain on dark'],['I','Pictures on or off'],['J','Page scripts on or off'],['K','What the page\'s scripts reported'],['X','Fast scripts on or off, where allowed'],['M','Give every key to the page. Esc takes them back'],['U','Show the source'],['S','Save the file'],['Q','Quit']]],
];
export const help = ()=>page('Keys','<h1>Keys</h1>'+keys.map(([name,list])=>'<h2>'+e(name)+'</h2><table>'+list.map(([k,v])=>'<tr><td class=k width=136>'+e(k)+'<td>'+e(v)).join('')+'</table>').join('')
  +'<h2>What it can open</h2><p>Web pages, text, JSON, ANSI art, PNG, JPEG and GIF pictures, and gopher://, gemini:// and finger:// addresses.<p>Page scripts run in a sealed engine that can reach the page and its own site, and nothing else.');

export const list = (title,items,empty,remove)=>page(title,'<h1>'+e(title)+'</h1>'+(items.length ? '<table>'+items.map((b,i)=>'<tr><td><a href="'+e(b.url)+'">'+e(b.title || b.url)+'</a><br><span class=dim>'+e(b.url)+'</span>'+(remove ? '<td><a href="about:bookmarks?remove='+i+'">Remove</a>' : '')).join('')+'</table>' : '<p class=dim>'+e(empty)));

export const failure = (error,url,retry = true)=>page(error.message,'<h1>'+e(error.message)+'</h1><p>'+e(error.detail ?? 'Something went wrong while opening this page.')+'<p class=dim>'+e(url)+(retry ? '<p><a href="'+e(url)+'">Try again</a>' : ''));

export const file = ({name,type,data},url,canSave)=>page(name,'<h1>'+e(name)+'</h1><p>This is a file, not a page.<table><tr><td class=k>Type<td>'+e(type || 'unknown')+'<tr><td class=k>Size<td>'+(data.length < 1024 ? data.length+' bytes' : data.length < 1048576 ? (data.length/1024).toFixed(1)+' KB' : (data.length/1048576).toFixed(1)+' MB')+'<tr><td class=k>From<td>'+e(url)+'</table>'
  +(canSave ? '<p><a href="about:save">Save it</a>' : '<p class=dim>Saving files is turned off here.'));

export const log = (title,lines,on)=>page('Script messages','<h1>Script messages</h1><p class=dim>'+e(title)+'</p>'+(!lines ? '<p>'+(on ? 'This page has no scripts.' : 'Scripts are off. Press J to turn them on.') : lines.length ? '<table>'+lines.map(([level,text])=>'<tr><td class=k>'+e(level)+'<td><pre style="margin:0;white-space:pre-wrap">'+e(text)+'</pre>').join('')+'</table>' : '<p>Nothing reported.'));

export const plain = (title,text)=>'<!doctype html><title>'+e(title)+'</title><style>body{margin:0 8px;background:#0d1119;color:#c8d3e6}pre{margin:0;white-space:pre-wrap}</style><pre>'+e(text)+'</pre>';
export const picture = (title,url)=>'<!doctype html><title>'+e(title)+'</title><style>body{margin:0;background:#0d1119;color:#c8d3e6;text-align:center}img{max-width:100%}</style><img src="'+e(url)+'" alt="'+e(title)+'">';
