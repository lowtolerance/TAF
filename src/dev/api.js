import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, posix } from 'node:path';
import { PROFILES } from '../term/caps.js';
import { examples, manifest, root } from './project.js';

const read = file => readFileSync(join(root,file),'utf8');

// Index the typed public subpaths. The wildcard directories also contain
// implementation helpers without a public declaration. Do not advertise them.
function* entries() {
  for (const [subpath, target] of Object.entries(manifest.exports)) {
    const file = target.slice(2).replace(/\.js$/,'.d.ts');
    if (!subpath.endsWith('/*')) {
      yield [manifest.name + subpath.slice(1),file];
      continue;
    }
    const dir = posix.dirname(file);
    for (const name of readdirSync(join(root,dir)).sort()) {
      if (name.endsWith('.d.ts'))
        yield [manifest.name + subpath.slice(1,-1) + name.slice(0,-5),dir+'/'+name];
    }
  }
}

// Read only TAF's own declaration conventions. The TypeScript checker verifies
// these lists in CI so a plain JS project can discover APIs without a compiler.
function symbols(file, values = new Set(), types = new Set(), seen = new Set()) {
  if (seen.has(file)) return;
  seen.add(file);
  for (const [, line] of read(file).matchAll(/^export (.+)$/gm)) {
    const star = line.match(/^\* from ['"](.+)\.js['"]/);
    const named = line.match(/^(type )?\{([^}]+)\}/);
    if (star) {
      symbols(posix.join(posix.dirname(file),star[1]+'.d.ts'),values,types,seen);
    } else if (named) {
      for (const item of named[2].split(',')) {
        const set = named[1] || item.trim().startsWith('type ') ? types : values;
        set.add(item.trim().split(/\s+/).at(-1));
      }
    } else if (line.startsWith('const ')) {
      for (const [, name] of line.matchAll(/(?:^const |,\s*)(\w+)\s*:/g)) values.add(name);
    } else {
      const [, kind, name] = line.match(/^(?:declare )?(\w+) (\w+)/);
      if (kind === 'default') values.add('default');
      else if (['interface','namespace','type'].includes(kind)) types.add(name);
      else values.add(name);
    }
  }
  return {values:[...values].sort(),types:[...types].sort()};
}

export function apiIndex() {
  const modules = Array.from(entries(), ([specifier,declaration]) =>
    ({specifier,declaration,...symbols(declaration)}));
  const [, fields] = read('src/ui/node.d.ts').match(/interface IntrinsicElements \{([^}]+)\}/);
  const props = Object.fromEntries(Array.from(fields.matchAll(/(\w+):\s*(\w+);/g), m=>[m[1],m[2]]));
  const aliases = read('src/index.d.ts').matchAll(/(\w+):\s*'(\w+)'/g);
  const components = Array.from(aliases, ([,name,intrinsic])=>({name,intrinsic,props:props[intrinsic]}));
  return {
    schema:1, version:manifest.version, modules, components, profiles:structuredClone(PROFILES),
    examples:examples.map(({path})=>existsSync(join(root,path+'x')) ? path+'x' : path),
  };
}
