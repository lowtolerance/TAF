// What `taf dev --audio` needs from this package: the files a page loads and
// a service for each preview session.
import { defineBank, isBank } from './bank.js';
import { createRemoteAudio } from './remote.js';

// Every file a page loads, by its path under src. Serve them with their folders.
export const files = ['mixer.js','stream.js','bank.js','session.js','synth.js','sample.js','tracker/load.js','tracker/project.js','tracker/player.js','fm/opl2.js','fm/song.js','fm/player.js','web/player.js','web/worklet.js','web/engine.js','web/bind.js','web/page.js'];
export const routes = Object.fromEntries(files.map(file => ['/audio/'+file,new URL('./'+file,import.meta.url).href]));

/** `app` is the app's module. It offers its sounds as an export named `sounds`. */
export function previewAudio(send, app) {
  if (!app.sounds) return null;
  const bank = isBank(app.sounds) ? app.sounds : defineBank(app.sounds);
  const remote = createRemoteAudio({bank,send});
  return {...remote, file:id => remote.service.supported ? bank.get(id)?.data : undefined};
}
