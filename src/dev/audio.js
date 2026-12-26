// Resolve the optional peer from the app. Core and silent projects do not
// need a native player, an engine install, or an import of the sound bank.
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';

function engine(entry, suffix = '') {
  return pathToFileURL(createRequire(entry).resolve('@lowtolerance/taf-audio'+suffix)).href;
}

export async function browserAudio(entry) {
  try {
    const module = engine(entry,'/preview');
    return {module,routes:(await import(module)).routes};
  } catch {
    console.error('Audio unavailable. Install @lowtolerance/taf-audio in the project to enable playback.');
    return {};
  }
}

export function localTerminal(input,output,env) {
  return Boolean(input.isTTY && output.isTTY && !env.SSH_CONNECTION && !env.SSH_CLIENT && !env.SSH_TTY);
}

export async function localAudio(entry) {
  if (!localTerminal(process.stdin,process.stdout,process.env)) {
    console.error('Local audio requires an interactive local terminal.');
    return;
  }
  try {
    const {createLocalAudio,defineBank,isBank} = await import(engine(entry));
    const {sounds} = await import(pathToFileURL(entry).href);
    const bank = isBank(sounds) ? sounds : defineBank(sounds);
    return createLocalAudio({bank});
  } catch {
    console.error('Continuing silently. Check the optional audio package and the app’s sounds export.');
  }
}
