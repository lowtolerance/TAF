// File access for a local terminal. The app only sees the three services below.
import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, extname, join, relative } from 'node:path';
import { createProject, exportHeader, saveProject } from './model.js';

// Never leave a half-written drawing behind.
function replace(path, text) {
  const temporary = `${path}.${process.pid}.tmp`;
  try {
    writeFileSync(temporary,text,{flag:'wx'});
    renameSync(temporary,path);
  } finally { rmSync(temporary,{force:true}); }
}

export function projectFiles(path, {size} = {}) {
  const label = file => relative(process.cwd(),file) || file;
  let open;
  if (path) {
    if (existsSync(path)) {
      if (size) throw Error('--size only applies to a new project');
      open = readFileSync(path,'utf8');
    } else {
      const match = /^(\d+)x(\d+)$/.exec(size ?? '60x14');
      if (!match) throw Error('Give a size like 80x25');
      const name = basename(path,extname(path)).replace(/[^\w -]+/g,'-').slice(0,40) || 'untitled';
      open = saveProject(createProject({name,cols:Number(match[1]),rows:Number(match[2])}));
    }
  } else if (size) throw Error('Name a new project file to choose its size');
  // The sample gets a file name on its first save. Never replace an unrelated file.
  let owned = !!path;
  const target = path ?? join(process.cwd(),'signal.json');
  return {
    open,
    save(json) {
      if (!owned && existsSync(target)) throw Error(`${label(target)} already exists`);
      replace(target,json);
      owned = true;
      return label(target);
    },
    exportJsx(source) {
      const file = join(dirname(target),basename(target,extname(target))+'.jsx');
      if (existsSync(file) && !readFileSync(file,'utf8').startsWith(exportHeader))
        throw Error(`${label(file)} was not made by Studio`);
      replace(file,source);
      return label(file);
    },
  };
}
