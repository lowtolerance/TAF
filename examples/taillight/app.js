// The TAF entry for `taf start` and `taf dev`. Sound plays on this machine.
import { exportWav, fileStore, localAudio } from './audio-node.js';
import { taillight } from './taillight.js';

export { taillight };

export default function app(ui) {
  return ui.push(taillight,{audio:localAudio(),store:fileStore(),exporter:exportWav});
}
