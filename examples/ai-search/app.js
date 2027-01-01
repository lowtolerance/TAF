// Synthetic board data. No model installation, external requests or disk writes.
import {pathToFileURL} from 'node:url';
import {createInvocation} from '@lowtolerance/taf/host';
import {createSearchIndex} from '@lowtolerance/taf/ai/search';
import {corpusEmbeddings} from '@lowtolerance/taf/ai/embeddings';
import {SearchBox} from '@lowtolerance/taf/ai/search-ui';
import {createElement as h,run} from '@lowtolerance/taf/ui';

const passages = [
  'Forgotten credentials prevent login. Recover account access and reset your password.',
  'Music on the radio includes tracker modules, tunes, bands and songs.',
  'Multiplayer games and co-op sessions let friends join the same match.',
  'Upload artwork, ANSI graphics, drawings and pictures to the gallery.',
  'Message boards and mail let people write letters and send replies.',
  'Archives store compressed files and backups. Restore data from a snapshot.'
];

const items = [
  ['account','document','Password reset','Open Account, choose Recovery and follow the instructions.'],
  ['fm','app','Nightline Radio','Listen to tracker modules from the board collection.'],
  ['party','message','Friday co-op','Join our multiplayer match at 8 PM. Two slots are open.'],
  ['gallery','file','gallery.txt','Upload original ANSI artwork to the weekly gallery.'],
  ['mail','document','Writing replies','Choose Reply from an open message to send mail.'],
  ['backup','file','restore.md','Choose a snapshot to restore archived data.']
];

export async function createDemo(enabled=true) {
  const host = createInvocation({tenant:'example',app:'lobby',user:'visitor',generation:1});
  const index = createSearchIndex({
    enabled,provider:enabled ? corpusEmbeddings({id:'demo-v1',passages}) : undefined
  });
  const writer = index.writer(host.identity,{scope:'app'});
  for (const [id,kind,title,text] of items) await writer.put({id,kind,title,text});
  const search=index.open(host.identity);
  const render=()=>h('column',{},
    h('text',{h:1,fg:11},'BOARD SEARCH  /  '+(enabled ? 'Local corpus' : 'Keyword only')),
    h('text',{h:1,fg:7},'Try: lost credentials, music, friends'),
    h('layer',{grow:1},h(SearchBox,{search})),
    h('text',{h:1,fg:8},'F10 exits | Synthetic records')
  );
  return {search,render,dispose:host.dispose};
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  const enabled = !process.argv.includes('--keyword');
  const {render,dispose} = await createDemo(enabled);
  try {
    await run(render,{onKey:({key},{exit})=>{if (key.name==='f10') exit();}});
  } finally { dispose(); }
}
