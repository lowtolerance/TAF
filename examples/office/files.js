// File access for a local terminal. The app only sees these functions.
import { closeSync, existsSync, fsyncSync, lstatSync, mkdirSync, openSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { homedir } from 'node:os';
import { basename, dirname, extname, isAbsolute, join, relative, resolve } from 'node:path';

export const kindOf = name => /\.(csv|tsv|grid)$/i.test(name) ? 'grid' : /\.deck$/i.test(name) ? 'deck' : /\.(db|sqlite3?|db3)$/i.test(name) ? 'base' : /\.(md|markdown|mdown|txt|text)$/i.test(name) ? 'write' : undefined;
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const maximum = 32*1024*1024;

export function localFiles({cwd = process.cwd(), config = join(process.env.XDG_CONFIG_HOME || join(homedir(),'.config'),'taf-office.json')} = {}) {
  const seen = new Map(), expand = path => resolve(cwd,path.replace(/^~(?=$|\/|\\)/,homedir()));
  const label = path => { const near = relative(cwd,path); return near && !near.startsWith('..') && !isAbsolute(near) ? near : path.startsWith(homedir()) ? '~'+path.slice(homedir().length) : path; };
  // Write beside the target, then swap, so a crash never leaves half a file.
  function replace(path, text) {
    const target = existsSync(path) ? realpathSync(path) : path, mode = existsSync(target) ? statSync(target).mode : undefined;
    const temporary = join(dirname(target),`.${basename(target)}.${process.pid}.tmp`);
    try {
      const file = openSync(temporary,'wx',mode);
      try { writeFileSync(file,text); fsyncSync(file); } finally { closeSync(file); }
      renameSync(temporary,target);
    } finally { rmSync(temporary,{force:true}); }
  }
  return {
    label, resolve:expand, exists:existsSync,
    /** Files that Office can open, newest first. */
    list(folder = cwd) {
      const out = [];
      for (const entry of readdirSync(folder,{withFileTypes:true})) {
        if (entry.name.startsWith('.')) continue;
        const path = join(folder,entry.name);
        try {
          const info = statSync(path);
          if (info.isDirectory()) { if (entry.name !== 'node_modules') out.push({name:entry.name,path,folder:true}); }
          else if (kindOf(entry.name)) out.push({name:entry.name,path,kind:kindOf(entry.name),time:info.mtimeMs,size:info.size});
        } catch { /* a broken link or a file that just went away */ }
      }
      return out.sort((a,b) => !!a.folder-!!b.folder || (a.folder ? a.name.localeCompare(b.name) : b.time-a.time));
    },
    parent:path => dirname(path), cwd,
    read(path) {
      const info = statSync(path);
      if (!info.isFile()) throw Error('That is not a file');
      if (info.size > maximum) throw Error('That file is larger than 32 MB');
      const bytes = readFileSync(path);
      let text;
      try { text = new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes); } catch { throw Error('That file is not UTF-8 text'); }
      seen.set(path,digest(bytes));
      return text;
    },
    /** True when another program changed the file after it was read or saved. */
    changed(path) { return existsSync(path) && seen.get(path) !== digest(readFileSync(path)); },
    write(path, text) {
      if (!existsSync(dirname(path))) throw Error(`There is no folder ${label(dirname(path))}`);
      if (existsSync(path) && !statSync(path).isFile()) throw Error('A folder has that name');
      replace(path,text);
      seen.set(path,digest(Buffer.from(text)));
    },
    /** Keep unsaved work when the terminal goes away. Never replaces a file. */
    rescue(name, path, text) {
      const folder = path ? dirname(path) : cwd, end = extname(name), stem = basename(name,end);
      for (let n = 1; n < 1000; n++) {
        const target = join(folder,`${stem}.recovered${n > 1 ? '-'+n : ''}${end}`);
        try { writeFileSync(target,text,{flag:'wx'}); return target; } catch (error) { if (error.code !== 'EEXIST') throw error; }
      }
    },
    prefs() {
      try { const data = JSON.parse(readFileSync(config,'utf8')); return data && typeof data === 'object' && !Array.isArray(data) ? data : {}; } catch { return {}; }
    },
    savePrefs(prefs) {
      mkdirSync(dirname(config),{recursive:true});
      if (existsSync(config) && lstatSync(config).isDirectory()) return;
      replace(config,JSON.stringify(prefs,null,2)+'\n');
    },
  };
}
