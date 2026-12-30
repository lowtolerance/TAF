import {closeSync,fstatSync,lstatSync,openSync,readSync} from 'node:fs';
import {parseArgs} from 'node:util';
import {maxLocalePackBytes,parseLocalePack,pseudoLocalePack} from '../services/locale-packs.js';

const usage = [
  '  taf locale check BASE.json TARGET.json --locale es',
  '  taf locale pseudo BASE.json',
  'Use UTF-8 JSON catalogs. Pseudo writes expanded JSON to standard output.',
].join('\n');

function readPack(path) {
  if (!path.trim() || /[\x00-\x1f\x7f-\x9f]/.test(path) || /^(?:[\\/]{2}|[a-z][a-z0-9+.-]*:\/\/)/i.test(path))
    throw Error('Expected a local locale pack path');
  let fd;
  try {
    if (!lstatSync(path).isFile()) throw Error();
    fd = openSync(path,'r');
    const info = fstatSync(fd);
    if (!info.isFile() || !info.size || info.size > maxLocalePackBytes) throw Error();
    const bytes = Buffer.alloc(info.size);
    for (let offset=0; offset<bytes.length;) {
      const n = readSync(fd,bytes,offset,bytes.length-offset,null);
      if (!n) throw Error();
      offset += n;
    }
    if (fstatSync(fd).size !== info.size) throw Error();
    return bytes;
  } catch {
    throw Error('Expected a readable local UTF-8 JSON file of up to 256 KiB');
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

export function localeCommand(args) {
  if (!args.length || (args.length===1 && ['-h','--help'].includes(args[0]))) return usage;
  const [action,...rest] = args;
  if (action==='pseudo' && rest.length===1 && !rest[0].startsWith('-'))
    return JSON.stringify(pseudoLocalePack(readPack(rest[0])));
  if (action!=='check') throw Error(usage);
  let parsed;
  try {
    parsed = parseArgs({args:rest,allowPositionals:true,options:{locale:{type:'string',multiple:true}}});
  } catch { throw Error(usage); }
  const {positionals,values:{locale}} = parsed;
  if (positionals.length!==2 || locale?.length!==1) throw Error(usage);
  const base = parseLocalePack(readPack(positionals[0]));
  const target = parseLocalePack(readPack(positionals[1]),{base,locale:locale[0]});
  const count = Object.keys(target).length;
  return 'Valid '+Intl.getCanonicalLocales(locale[0])[0]+' locale pack with '+count+(count===1?' message':' messages');
}
