import {readdirSync, readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
import {createCatalog} from '@lowtolerance/taf/manifest';

// This local host pins trusted modules independently of the inventory.
import {bulletin} from './bulletin.js';
import {tally} from './tally.js';
const entries = new Map([
  ['nightline.bulletin',{entry:'bulletin',version:'1.0.0',app:bulletin}],
  ['nightline.tally',{entry:'tally',version:'1.0.0',app:tally}],
]);

// Scan the checkout's trusted data directory once at module load.
const directory = fileURLToPath(new URL('./catalog/',import.meta.url));
const inventory = readdirSync(directory,{withFileTypes:true})
  .filter(file=>file.isFile() && file.name.endsWith('.json'))
  .map(file=>file.name).sort()
  .map(name=>readFileSync(join(directory,name),'utf8'));

export function desktopCatalog(audio, allowed, announce) {
  let count = 0;
  const counter = Object.freeze({read:()=>count, increment:()=>++count});
  return createCatalog(inventory,entries,id=>{
    if (!allowed(id)) return;
    const services = new Map([['audio',audio]]);
    if (id === 'nightline.tally') {
      services.set('counter',counter);
      services.set('announce',announce);
    }
    return services;
  });
}
