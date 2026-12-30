// Optional, static inputs to the single-file exporter. The build never has
// to evaluate the app to learn its description, keyboard legend or colors.
import {lstatSync,readFileSync,realpathSync} from 'node:fs';
import {join,relative} from 'node:path';
import {parseUniqueJSON} from '../services/json.js';
import {ProjectError} from './compiler.js';

const fail = message => { throw new ProjectError('TAF_WEB',message); };
const escape = text => text.replace(/[&<>"]/g,ch=>'&#'+ch.charCodeAt(0)+';');
const record = value => value !== null && typeof value==='object' && !Array.isArray(value);
const printable = (value,max) => typeof value==='string' && value.length<=max && value.trim() &&
  !/[\p{Cc}\p{Bidi_Control}\p{Cs}]/u.test(value);

function source(directory,name,limit) {
  const path=join(directory,'src',name), info=lstatSync(path,{throwIfNoEntry:false});
  if (!info) return;
  if (!info.isFile() || info.size>limit || relative(realpathSync(directory),realpathSync(path))!==join('src',name))
    fail('Expected a regular src/'+name+' of at most '+limit+' bytes inside this project.');
  try { return new TextDecoder('utf-8',{fatal:true}).decode(readFileSync(path)).replace(/\r\n?/g,'\n'); }
  catch { fail('Cannot read src/'+name+' as UTF-8.'); }
}

export function pageTheme(directory,label) {
  const json=source(directory,'web.json',16384);
  let config={};
  if (json!==undefined) {
    try { config=parseUniqueJSON(json,'Duplicate field'); }
    catch { fail('Use valid JSON with unique fields in src/web.json.'); }
  }
  if (!record(config) || Object.keys(config).some(k=>!['title','description','themeColor','controls'].includes(k)))
    fail('Expected title, description, themeColor or controls in src/web.json.');
  const {title=label,description,themeColor,controls=[]}=config;
  if (!printable(title,128) || (description!==undefined && !printable(description,1024)) ||
      (themeColor!==undefined && (typeof themeColor!=='string' || !/^#[a-f0-9]{6}$/i.test(themeColor))))
    fail('Use a title up to 128 characters, description up to 1024 and #RRGGBB themeColor in src/web.json.');
  if (!Array.isArray(controls) || controls.length>16 || controls.some(c=>!record(c) ||
      Object.keys(c).length!==2 || !printable(c.key,32) || !printable(c.label,80)))
    fail('Use up to 16 controls with a key and label in src/web.json.');
  const meta=[['description',description],['theme-color',themeColor]].filter(([,value])=>value)
    .map(([name,value])=>'<meta name="'+name+'" content="'+escape(value)+'">').join('\n');
  const legend=controls.map(({key,label})=>'<span><kbd>'+escape(key)+'</kbd> '+escape(label)+'</span>').join('');
  return {title:escape(title),meta,footer:legend ? '<footer data-taf="controls">'+legend+'</footer>' : '',
    css:source(directory,'web.css',131072)};
}

// Bundle through the project's CSS parser so escaped URLs and @imports
// cannot silently introduce another file into an offline export.
export async function pageStyles(esbuild,directory,css) {
  if (!css) return '';
  const result=await esbuild.build({absWorkingDir:directory,write:false,bundle:true,logLevel:'silent',
    charset:'utf8',minifyWhitespace:true,legalComments:'none',
    stdin:{contents:css,loader:'css',sourcefile:'src/web.css',resolveDir:directory},
    plugins:[{name:'taf-css',setup(build) {
      build.onResolve({filter:/.*/},({kind,path})=>{
        if (kind==='url-token' && /^(?:data:|#)/i.test(path)) return {path,external:true};
        return {errors:[{text:'Keep src/web.css self-contained. Remove @import and use data: or # URLs.'}]};
      });
    }}]});
  return result.outputFiles[0].text.replace(/<\/(?:style|script)/gi,match=>'<\\/'+match.slice(2));
}
