// Disposable local terminal demonstration. No web listener, existing checkout,
// shared credentials, operator approval or software activation.
import {parseArgs} from 'node:util';
import {runApp} from '@lowtolerance/taf/runtime';
import {TerminalSession,Disconnected} from '@lowtolerance/taf/session';
import {stdioTransport} from '@lowtolerance/taf/transport/stdio';
import {makeCaps} from '@lowtolerance/taf/term/caps';
import {createStudioHost} from '../examples/studio/host.js';

const {values:{plain,profile}}=parseArgs({options:{
  plain:{type:'boolean',default:false},profile:{type:'string',default:'modern'},
}});
if (!['ansi','modern'].includes(profile)) throw Error('Use --profile ansi or --profile modern.');
const developer={tenant:'local',user:'developer',app:'local.set-list',trusted:true,reviewer:'sysop'};
const authorActions=['provision','open','read','save','validate','build','test','qualify','submit','capture','live'];
console.error('Disposable trusted Studio. Edits and submissions are discarded on exit.');
const host=createStudioHost({projects:[developer],authorize:({tenant,user,app,action})=>
  tenant===developer.tenant && user===developer.user && app===developer.app && authorActions.includes(action)});
let transport;
try {
  transport=stdioTransport({caps:makeCaps(profile),alternateScreen:!plain});
  const session=new TerminalSession(transport,{plain,mouse:false});
  await runApp(session,host.studio({...developer,signal:session.signal}));
} catch (error) {
  if (!(error instanceof Disconnected)) throw error;
} finally {
  transport?.close();
  await host.close();
}
