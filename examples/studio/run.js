import { parseArgs } from 'node:util';
import { resolve } from 'node:path';
import { TerminalSession, Disconnected } from '@lowtolerance/taf/session';
import { runApp } from '@lowtolerance/taf/runtime';
import { stdioTransport } from '@lowtolerance/taf/transport/stdio';
import { loadProject } from './model.js';
import { projectFiles } from './files.js';
import studio from './app.js';

let services, mouse;
try {
  const {values,positionals} = parseArgs({allowPositionals:true,
    options:{size:{type:'string'}, mouse:{type:'string'}}});
  if (positionals.length > 1 || (values.mouse && !['sgr','legacy','none'].includes(values.mouse)))
    throw Error('Usage: npm run studio -- [project.json] [--size 80x25] [--mouse sgr|legacy|none]');
  mouse = values.mouse;
  services = projectFiles(positionals[0] && resolve(positionals[0]),values);
  // Report a damaged file before taking over the screen.
  if (services.open !== undefined) loadProject(services.open);
} catch (error) {
  console.error(error.message);
  process.exit(1);
}

const terminal = stdioTransport();
try {
  await runApp(new TerminalSession(terminal,{mouse}),studio,services);
} catch (error) {
  if (!(error instanceof Disconnected)) throw error;
} finally {
  terminal.close();
}
