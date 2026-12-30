import {accessSync, chmodSync, closeSync, constants, fsyncSync, lstatSync, opendirSync,
  openSync, realpathSync, renameSync, unlinkSync, writeFileSync} from 'node:fs';
import {basename, dirname, join, resolve} from 'node:path';
import {digest, regular} from '../packages/files.js';
import {ProjectError} from './compiler.js';

const roots = ['AGENTS.md','README.md','package.json','taf.json','tsconfig.json'];
const limit = 64 * 1024;
const extension = /\.(?:[jt]sx?|[cm][jt]s|json|md)$/i;
const stat = path=>lstatSync(path,{throwIfNoEntry:false});
const file = info=>info?.isFile() && info.nlink===1;

// Apply the same allowlist to the navigator and to direct calls. File names
// are portable project paths. No hidden names, drives, streams or devices.
function allowed(name,root='src') {
  if (typeof name!=='string' || name.length>240) return false;
  if (roots.includes(name)) return true;
  const parts = name.split('/');
  return parts[0]===root && parts.length<=10 && parts.every(part=>
    /^[\w-][\w.-]*$/.test(part) && !part.endsWith('.') &&
    !/^(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/i.test(part) &&
    !/(?:node_modules|secret|password|credential|passphrase|private[_.-]?key|api[_.-]?key)/i.test(part) &&
    !/(?:^|[_.-])(?:env|tokens?|keys?|id_rsa|id_ed25519)(?:[_.-]|$)/i.test(part));
}

function fail(message,code='TAF_SOURCE') {
  throw new ProjectError(code,message);
}

function checked(operation) {
  try { return operation(); }
  catch (error) {
    if (error instanceof ProjectError) throw error;
    fail('Cannot access project sources. Check file permissions and reload.');
  }
}

function validate(text) {
  if (typeof text!=='string' || text.startsWith('\ufeff') ||
      /[\x00-\x09\x0b-\x1f\x7f-\x9f\ud800-\udfff\p{Bidi_Control}]/u.test(text))
    fail('Use UTF-8 source with spaces, LF line breaks and no control characters.');
}

function snapshot(name,mode,bytes,text) {
  return {text,revision:digest(Buffer.concat([Buffer.from(name+'\0'+mode+'\0'),bytes]))};
}

// For a trusted local checkout. Re-check file identities and revisions, but
// do not claim to sandbox a process racing directory mutations or running code.
export function openProjectSources({directory=process.cwd(),writable=false,assets=[]}={}) {
  if (typeof directory!=='string' || !directory.trim() || typeof writable!=='boolean')
    fail('Choose a project directory and an explicit boolean write policy.');
  // Explicit existing text assets only. Never walk an asset tree or
  // broaden the default source policy when a project contains assets.
  if (!Array.isArray(assets) || assets.length>16 ||
      Array.from(assets).some(name=>!allowed(name,'assets') || !name.startsWith('assets/') ||
        !/\.(?:md|txt|json)$/i.test(name)) || new Set(assets).size!==assets.length)
    fail('Select up to 16 distinct text assets under assets/.');
  const selected = new Set(assets);
  const root = checked(()=>{
    const path = resolve(directory);
    if (!stat(path)?.isDirectory()) fail('Select an ordinary project directory.');
    return realpathSync(path);
  });
  const initial = checked(()=>stat(root));
  function checkRoot() {
    const info = stat(root);
    if (!info?.isDirectory() || info.dev!==initial.dev || info.ino!==initial.ino)
      fail('Project directory changed. Reopen the project.');
  }

  function list() {
    checkRoot();
    const names = roots.filter(name=>file(stat(join(root,name))));
    let visited = 0;
    function scan(folder) {
      const handle = opendirSync(join(root,folder));
      try {
        for (let item; (item=handle.readSync());) {
          if (++visited>1024) fail('Limit src to 1024 entries.','TAF_SOURCE_LIMIT');
          const name = folder+'/'+item.name;
          if (!allowed(name)) continue;
          const info = stat(join(root,name));
          if (info?.isDirectory()) scan(name);
          else if (file(info) && extension.test(name)) names.push(name);
        }
      } finally { handle.closeSync(); }
    }
    if (stat(join(root,'src'))?.isDirectory()) scan('src');
    for (const name of selected) {
      load(name);
      names.push(name);
    }
    return names.sort();
  }

  function load(name) {
    checkRoot();
    if (!selected.has(name) && (!allowed(name) || !(roots.includes(name) || extension.test(name))))
      fail('Choose an existing project source from the file list.');
    let parent = root;
    for (const part of name.split('/').slice(0,-1)) {
      parent = join(parent,part);
      if (!stat(parent)?.isDirectory()) fail('Use ordinary directories under src.');
    }
    const path = join(root,name);
    const info = stat(path);
    if (!file(info)) fail('Choose an existing file without links.');
    if (info.size>limit) fail('Source exceeds 64 KiB.','TAF_SOURCE_LIMIT');
    const bytes = info.size===0 ? Buffer.alloc(0) : regular(path,limit);
    let raw;
    try { raw = new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes); }
    catch { fail('Save the source as valid UTF-8.'); }
    const bom = raw.startsWith('\ufeff') ? '\ufeff' : '';
    const crlf = raw.includes('\r\n');
    if (crlf && /(?<!\r)\n/.test(raw)) fail('Use consistent LF or CRLF line endings.');
    const text = raw.slice(bom.length).replaceAll('\r\n','\n');
    validate(text);
    const mode = info.mode & 0o777;
    return {path,bom,crlf,mode,source:snapshot(name,mode,bytes,text)};
  }

  function save(name,change) {
    if (!writable) fail('Project sources are read-only.','TAF_SOURCE_READONLY');
    const {text,revision} = change ?? {};
    const {path,bom,crlf,mode,source} = load(name);
    function checkVersion(current) {
      if (current.revision!==revision)
        fail('Source changed. Review the latest file before retrying.','TAF_SOURCE_STALE');
    }
    checkVersion(source);
    if (!(mode & 0o222)) fail('File is read-only.','TAF_SOURCE_READONLY');
    accessSync(path,constants.W_OK);
    if (typeof text==='string' && text.length>limit) fail('Source exceeds 64 KiB.','TAF_SOURCE_LIMIT');
    validate(text);
    if (text===source.text) return source;
    const bytes = Buffer.from(bom+(crlf ? text.replaceAll('\n','\r\n') : text));
    if (bytes.length>limit) fail('Source exceeds 64 KiB.','TAF_SOURCE_LIMIT');

    // The exclusive sibling also serializes cooperating saves. Never touch an
    // existing stage, including a recovery copy left by an interrupted save.
    const stage = join(dirname(path),'.taf-'+basename(path)+'.editing');
    let fd, moved = false;
    try { fd = openSync(stage,'wx',0o600); }
    catch (error) {
      if (error.code==='EEXIST') fail('Save already in progress. Check the .editing file before retrying.');
      throw error;
    }
    try {
      try { writeFileSync(fd,bytes); fsyncSync(fd); }
      finally { closeSync(fd); }
      chmodSync(stage,mode);
      checkVersion(load(name).source);
      renameSync(stage,path);
      moved = true;
    } finally { if (!moved) unlinkSync(stage); }
    return snapshot(name,mode,bytes,text);
  }

  return Object.freeze({
    list:()=>checked(list),
    read:name=>checked(()=>load(name).source),
    save:(name,change)=>checked(()=>save(name,change)),
  });
}
