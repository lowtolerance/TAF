import { draw } from '@lowtolerance/taf/ui/draw';
import { atlas as runAtlas } from '../signal-atlas.js';

// Center each label against the whole screen, as Screen.center does even
// when an odd screen width puts the receiver half a cell off center.
function Receiver({ band: [rate, title, note], saved, x, y, w }) {
  return <>
    <box x={x} y={y} w={w} h={10} fg={14} kind="double" title=" RECEIVER " />
    <text y={y+2} align="center" fg={11}>{rate}  /  {title}</text>
    <text y={y+4} align="center" fg={15}>{note}</text>
    <text y={y+6} align="center" fg={14}>[Enter] {saved ? 'Forget' : 'Save'} signal</text>
    <text y={y+8} align="center" fg={8}>[Esc] Back</text>
  </>;
}

function paintReceiver(screen, band, saved, x, y, w) {
  draw(screen, <Receiver band={band} saved={saved} x={x} y={y} w={w} />);
}

export function atlas(ui) {
  return runAtlas(ui, paintReceiver);
}
