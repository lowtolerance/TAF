// The packed consumer uses only public TAF entry points. The operator fixture
// separately creates disposable signed releases for the two app functions.
import assert from 'node:assert/strict';
import {defineIntent,intentsFor,openItem,pasteClipboard,viewDocument,
  type IntentOptions,type IntentStatus,type SharedDocument} from '@lowtolerance/taf/intents';
import type {BoundApplication,SecurityHost} from '@lowtolerance/taf/security';
import {runApp} from '@lowtolerance/taf/runtime';
import {TerminalSession} from '@lowtolerance/taf/session';
import {MemoryTransport} from '@lowtolerance/taf/transport/memory';
import {Link} from '@lowtolerance/taf/ui/link';

const writer = 'example.editor', reader = 'example.reader';
const revision = 'd7ec8784-9bbd-4277-ae7c-01cbd04d6380';
const open = openItem(reader);
const view = viewDocument(reader,['text/plain']);
const preview = viewDocument(reader,['text/plain'],2);
const paste = pasteClipboard(reader,['text/plain'],2);
const count = defineIntent({
  app:reader,action:'count',version:1,
  input:(value):value is string=>typeof value==='string' && value.length<=80,
  output:(value):value is number=>typeof value==='number' && Number.isSafeInteger(value),
});
export const intents:IntentOptions = {
  contracts:[open,view,preview,paste,count],
  routes:[{name:'help',path:'/help/:id',intent:open,input:dest=>dest.params.id!},
    {name:'index',path:'/index',intent:open,publicURL:'https://docs.example.org/help',input:()=>'index'}],
  authorize:q=>q.source===writer && q.target===reader && q.user==='demo' && q.tenant==='local',
  authorizeInput:(q,value)=>q.action!=='open' || value==='index',
  exchange:{read(scope,ref) {
    if (scope.user!=='demo') return;
    if (scope.action==='paste-clipboard' && scope.version===2 && ref==='selection')
      return {type:'text/plain',revision,data:'Selection'};
    if (scope.action==='view-document' && ref==='draft')
      return {type:'text/plain',revision,data:'First draft'};
  }},
};
let visited = false, held:SharedDocument|undefined;
const read:BoundApplication = ui=>{
  const port = intentsFor(ui);
  switch (port.incoming?.action) {
    case 'open': {
      const {source,input} = port.receive(open);
      assert.equal(source,writer);
      assert.equal(input,'index');
      visited=true;
      return 'opened';
    }
    case 'view-document': {
      const {document} = port.receive(port.incoming.version===2 ? preview : view);
      assert.ok(document);
      assert.equal(document.revision,revision);
      assert.equal(document.read(),'First draft');
      held=document;
      return 'opened';
    }
    case 'paste-clipboard': {
      const {document} = port.receive(paste);
      assert.equal(document?.read(),'Selection');
      return 'opened';
    }
    case 'count': return port.receive(count).input.length;
    default: throw Error('Expected an action');
  }
};
const edit:BoundApplication = async ui=>{
  const port = intentsFor(ui);
  assert.equal(port.discover().length,5);
  const navigation = port.navigation;
  const to = navigation.href('help',{id:'Index'});
  assert.equal(to,'/help/index');
  assert.ok(Link({id:'help',navigation,to,children:'Help',onError:error=>{ throw error; }}));
  assert.equal(await navigation.open('/help/hidden'),false);
  assert.ok(await navigation.open(to));
  assert.ok(visited);
  assert.ok(await port.openURL('https://docs.example.org/help'));
  const size:number = await port.invoke(count,'Draft');
  assert.equal(size,5);
  if (false) {
    // @ts-expect-error A count request must carry text.
    await port.invoke(count,42);
    // @ts-expect-error Returned count is a number.
    const bad:string = await port.invoke(count,'one');
    void bad;
    // @ts-expect-error A text request is not a document presentation.
    await port.present(count,'selection');
  }
  const result:IntentStatus = await port.invoke(view,null,port.share(view,'draft'));
  assert.equal(result,'opened');
  assert.ok(held);
  assert.throws(()=>held!.read());
  const pasted:IntentStatus = await port.present(paste,'selection');
  assert.equal(pasted,'opened');
  assert.equal(await port.present(preview,'draft'),'opened');
  assert.throws(()=>held!.read());
};
export const apps = {
  [writer]:{app:edit},
  [reader]:{app:read,actions:['open','view-document','paste-clipboard','count']},
};
export async function exercise(host:SecurityHost) {
  const session = new TerminalSession(new MemoryTransport({cells:true}));
  try {
    const catalog = host.catalog({tenant:'local',user:'demo',signal:session.signal});
    await catalog.launch(writer,(app,services)=>runApp(session,app,services));
    assert.equal(host.active,0);
    assert.equal(session.reading,false);
    console.log('Installed W8 verified signed navigation, denied item, typed reply, document handoff and revocation.');
  } finally { session.close(); }
}
