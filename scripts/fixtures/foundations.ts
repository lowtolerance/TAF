import assert from 'node:assert/strict';
import {createElement as h,createView} from '@lowtolerance/taf';
import {Screen} from '@lowtolerance/taf/term/screen';
import {createEventDecoder} from '@lowtolerance/taf/term/events';
import {clip,measure} from '@lowtolerance/taf/term/measure';
import {createAudio} from '@lowtolerance/taf/audio';
import {createHub} from '@lowtolerance/taf/interop';
import {createCatalog,parseManifest} from '@lowtolerance/taf/manifest';
import {createInvocation} from '@lowtolerance/taf/host';
import {CommandMenu,commandHints} from '@lowtolerance/taf/ui/command-menu';
import {createCommands} from '@lowtolerance/taf/ui/commands';
import {createDocument} from '@lowtolerance/taf/ui/document';
import {createSettings} from '@lowtolerance/taf/settings';
import {createLocale} from '@lowtolerance/taf/locale';
import {createPanels,panelTree} from '@lowtolerance/taf/ui/panels';
import {renderPlain} from '@lowtolerance/taf/ui/semantics';

const app = 'example.rooms', user = 'caller', tenant = 'example';
const data = createSettings().open({app,user,tenant});
data.update(1,()=>({quiet:true}));
assert.equal(data.read().revision,1);
const hub = createHub({canSee:(viewer,other)=>viewer===user && other==='peer'});
const caller = hub.open({app,user,tenant,grants:['watch','join']});
const peer = hub.open({app,user:'peer',tenant,grants:['presence','offer']});
peer.enter(({user:id})=>id===user);
const json = JSON.stringify({id:app,schema:1,version:'1.0.0',entry:'start',
  label:'Rooms',taf:'^1.3.0',requires:['friends'],optional:['audio']});
const {entry,version} = parseManifest(json);
const catalog = createCatalog([json],new Map([[app,{entry,version,app:()=>caller.snapshot()}]]),
  ()=>new Map([['friends',caller]]));
const [friend] = catalog.launch(app,(run,services)=>{
  assert.equal(services.friends,caller);
  assert.equal(services.audio,undefined);
  return run();
});
assert.equal(caller.join(friend.invite!),'joined');
assert.equal(createAudio().play('success').active,false);
const message = createLocale({catalogs:{en:{'app.join':'Joined {name}'}}}).text('app.join',{name:friend.user});
const [panel] = createPanels([{label:'Rooms',id:'rooms',lines:[message]}]).snapshot();
const view = createView({motion:{mode:'off'}});
view.draw(new Screen(32,6),panelTree(panel));
assert.equal(view.motion.stats().cells,0);
assert.match(renderPlain(view.describe()),/Joined peer/);
assert.equal(clip(measure(message,{encoding:'cp437',width:'grapheme'}),6),'Joined');
createEventDecoder(()=>{},()=>({cols:32,rows:6,revision:0}));
peer.close();
caller.close();
assert.equal(hub.stats().ports,0);

const scope = createInvocation({tenant,user,app,generation:1},{preferences:createSettings(),audio:{}});
assert.equal(scope.services.preferences?.read().revision,0);
assert.equal(scope.services.audio?.supports('ambience'),false);
const doc = createDocument([{id:'post',text:message}]);
const sheet = doc.viewport({width:12,height:1,profile:{encoding:'utf8',width:'grapheme'},anchor:doc.find('peer')});
assert.equal(sheet.lines[0].text,message);
const commands = createCommands([{id:'post.open',label:'Show',key:'o',run(){}}],
  {signal:scope.identity.signal});
view.draw(new Screen(30,6),h(CommandMenu,{commands,id:'posts'}));
assert.deepEqual(commandHints(commands),['[O] Show']);
assert.equal(await commands.dispatch({name:'char',ch:'O',alt:true}),false);
assert.ok(await commands.dispatch({name:'char',ch:'O'}));
scope.dispose();
assert.equal(await commands.invoke('post.open'),false);
