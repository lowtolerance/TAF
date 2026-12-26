import test from 'node:test';
import assert from 'node:assert/strict';
import {Screen, rgb, REVERSE} from '../../src/term/screen.js';
import {blendWriter} from '../../src/ui/blend.js';

test('a translucent block samples the visible color of a blank cell',()=>{
  const screen = new Screen(4,1);
  const black = rgb(0,0,0);
  screen.set(0,0,' ',7,black);
  screen.set(1,0,' ',7,rgb(255,0,0));
  screen.set(2,0,'X',7,black);
  screen.set(3,0,' ',7,black,REVERSE);
  const write = blendWriter(screen,screen.set.bind(screen),{x:0,y:0},
    {frame:{cols:4},opacity:0.55},0,0);
  for (let x=0;x<4;x++) write(x,0,'█',black,black,0,1);
  assert.equal(screen.ch.join(''),'████');
  const gray = rgb(77,77,77);
  assert.deepEqual([...screen.fg],[black,rgb(115,0,0),gray,gray]);
});
