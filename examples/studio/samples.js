// Use only the installed, trusted SDK catalog. Never load project metadata
// to select a bundled example or allow a path outside the gallery.
import {apiIndex,apiSpec} from '@lowtolerance/taf/dev';

export const samples=apiIndex().discovery.examples.flatMap(name=>{
  const [entry]=apiSpec({example:name}).examples;
  if (!entry.topics.includes('studio-sample')) return [];
  const match=/^examples\/([a-z0-9-]+)\/app\.jsx?$/.exec(entry.path);
  if (!match || entry.exportName!=='default') throw Error('Invalid Studio sample');
  return [[name,match[1]]];
});
