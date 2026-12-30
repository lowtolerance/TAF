import {Disconnected} from '@lowtolerance/taf/session';
import {runApp} from '@lowtolerance/taf/runtime';
import {stdioTransport} from '@lowtolerance/taf/transport/stdio';
import {openLocalSession} from '@lowtolerance/taf/term/client';
import taut from './app.js';

const terminal=stdioTransport();
try { await runApp(await openLocalSession(terminal,{detect:process.argv.includes('--detect')}),taut); }
catch(error) { if(!(error instanceof Disconnected)) throw error; }
finally { terminal.close(); }
