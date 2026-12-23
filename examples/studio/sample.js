// An editable starting point. Twelve frames of rings that loop without a seam.
import { createProject, blankFrame } from './model.js';

const letters = [
  '███ ███ ███ █  █ ███ █  ',
  '█    █  █   ██ █ █ █ █  ',
  '███  █  █ █ █ ██ ███ █  ',
  '  █  █  █ █ █  █ █ █ █  ',
  '███ ███ ███ █  █ █ █ ███',
];
const shades = [' ',' ','·','░','▒','▓'];
const inks = [8,4,4,6,6,14];

export function sampleProject() {
  const project = createProject({name:'signal'}), {cols,rows} = project;
  const left = Math.floor((cols-letters[0].length)/2), top = Math.floor((rows-letters.length)/2);
  project.frames = Array.from({length:12}, (_,step) => {
    const frame = blankFrame(cols,rows,80);
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
      const i = y*cols+x;
      const radius = Math.hypot((x-(cols-1)/2)/2, y-(rows-1)/2);
      const wave = (Math.sin(radius*0.95-step*Math.PI/6)+1)/2;
      const level = Math.min(shades.length-1, Math.floor(wave*shades.length));
      frame.ch[i] = shades[level];
      frame.fg[i] = inks[level];
      const lx = x-left, ly = y-top;
      if (lx >= -2 && lx < letters[0].length+2 && ly >= -1 && ly <= letters.length) {
        const solid = letters[ly]?.[lx] === '█';
        frame.ch[i] = solid ? '█' : ' ';
        // A highlight crosses the word once per loop.
        const glint = Math.abs(lx-ly-(step*3-4)) < 2;
        frame.fg[i] = solid ? (glint ? 15 : 11) : 7;
      }
    }
    return frame;
  });
  return project;
}
