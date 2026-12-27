import test from 'node:test';
import assert from 'node:assert/strict';
import { assertCleanCapture, recordApp } from '@lowtolerance/taf/testing';
import { decodeCP437, encodeCP437 } from '@lowtolerance/taf/term/cp437';
import office from '../examples/office/app.js';
import { Deck } from '../examples/office/deck.js';
import { samples } from '../examples/office/samples.js';
import { themeFor } from '../examples/office/theme.js';

const sample = samples.find(s => s.kind === 'deck');
const make = (text = sample.text) => new Deck({colors:kind => themeFor('night',kind),say() {}},{text});
const textOf = frame => frame.ch.join('');
const open = [{key:'down'},{key:'down'},{key:'down'},{key:'enter'},{key:'f4'}];

test('Deck previews reflect the live slide, keep notes private and navigate by grid or click', () => {
  const deck = make();
  deck.tools().find(t => t.label === 'Sorter').run();
  const wide = textOf(deck.paint(110,29));
  assert.match(wide,/Slide sorter  1-6 of 6/);
  assert.match(wide,/May +July +September/);
  assert.match(wide,/3 steps +Notes/);
  assert.doesNotMatch(wide,/Give people a moment/);
  deck.key({name:'down'});
  assert.equal(deck.index,3);
  deck.key({name:'up'});
  const card = deck.sorter.cards[1];
  deck.pointer({action:'click',col:card.x+2,row:card.y+3});
  assert.equal(deck.index,1);
  assert.match(deck.describe(),/Why the pier/);
  deck.paint(110,29);
  assert.equal(deck.sorter.cards[1].frame,card.frame);
  assert.equal(deck.dirty,false);
  assert.equal(deck.serialize(),sample.text);
  deck.pointer({action:'click',col:card.x+2,row:card.y+3});
  assert.equal(deck.focus,'slide');
  deck.paint(110,29);
  deck.key({name:'char',ch:'X'});
  deck.key({name:'f4'});
  assert.match(textOf(deck.paint(110,29)),/XWhy the pier/);
  deck.setMeta({theme:'paper'});
  deck.paint(110,29);
  assert.notEqual(deck.sorter.cards[1].frame.bg[0],card.frame.bg[0]);
});

test('Deck sorter moves, duplicates and pastes entire slides including their builds and notes', () => {
  const deck = make();
  deck.key({name:'f4'});
  deck.paint(110,29);
  deck.key({name:'right'});
  const original = deck.slide;
  deck.key({name:'right',shift:true});
  assert.equal(deck.index,2);
  assert.equal(deck.slide,original);
  assert.equal(deck.dirty,true);
  deck.undo();
  assert.equal(deck.index,1);
  assert.equal(deck.dirty,false);
  deck.redo();
  assert.equal(deck.index,2);
  deck.key({name:'char',ch:'d'});
  assert.equal(deck.index,3);
  assert.notEqual(deck.slide,original);
  const clip = deck.cut();
  assert.equal(clip.kind,'slide');
  assert.match(clip.text,/Give people a moment/);
  deck.paste(clip);
  assert.equal(deck.slide.build,true);
  assert.equal(deck.slides.length,7);
  deck.key({name:'delete'});
  assert.equal(deck.slides.length,6);
  for (let i = 0; i < 5; i++) assert.equal(deck.undo(),true);
  assert.equal(deck.serialize(),sample.text);
  assert.equal(deck.dirty,false);
});

test('Deck pages through large decks, keeps selection on resize and shows notes even at 44x12', () => {
  const deck = make(Array.from({length:100},(_,i) => '# Talk '+i+'\n\n???\nNote '+i).join('\n---\n'));
  deck.key({name:'f4'});
  deck.paint(80,21);
  assert.equal(deck.sorter.cards.length,4);
  deck.key({name:'pagedown'});
  assert.equal(deck.index,4);
  deck.key({name:'end'});
  assert.match(textOf(deck.paint(80,21)),/> 100/);
  assert.match(textOf(deck.paint(44,9)),/> 100  Talk 99/);
  deck.pointer({action:'wheel',deltaRows:-1});
  assert.equal(deck.index,98);
  deck.key({name:'f3'});
  assert.match(textOf(deck.paint(44,9)),/Note 98/);
  deck.key({name:'char',ch:'X'});
  assert.match(textOf(deck.paint(44,9)),/XNote 98/);
  deck.undo();
  assert.equal(deck.dirty,false);
  deck.key({name:'f3'});
  assert.match(textOf(deck.paint(44,9)),/Talk 98/);
});

test('Deck passes encoding to line charts in previews and editor, including a capability change', () => {
  const deck = make(sample.text.replace('type: column','type: line'));
  deck.key({name:'f4'});
  assert.match(textOf(deck.paint(110,29)),/[\u2800-\u28ff]/);
  deck.app.encoding = 'cp437';
  const classic = textOf(deck.paint(110,29));
  assert.doesNotMatch(decodeCP437(encodeCP437(classic)),/\?/);
  deck.select(2);
  deck.key({name:'enter'});
  assert.doesNotMatch(decodeCP437(encodeCP437(textOf(deck.paint(110,29)))),/\?/);
});

test('Deck jumps by title, presents from sorter, hides notes on blank and returns to the last slide', async () => {
  for (const profile of ['ansi','web']) {
    async function replay(steps) {
      const {capture} = await recordApp(office,{profile,cols:110,rows:32,reducedMotion:true,inspect:true,steps:[...open,...steps]});
      assertCleanCapture(capture);
      return capture;
    }
    const jump = await replay([{text:'g'},{text:'Saturdays'},{key:'enter'}]);
    assert.match(jump.text,/Slide 3 of 6/);
    assert.doesNotMatch(jump.text,/Slide sorter/);
    const notes = [{key:'f5'},{key:'right'},{text:'s'}];
    const show = await replay(notes);
    assert.match(show.text,/Give people a moment/);
    assert.match(show.text,/Next +A season of Saturdays/);
    assert.match(show.text,/█+░+/);
    const blank = await replay([...notes,{text:'b'}]);
    assert.equal(blank.text.trim(),'');
    assert.ok(blank.semantics.some(item => item.label === 'Blank screen'));
    const back = await replay([...notes,{key:'escape'},{resize:[44,12]}]);
    assert.match(back.text,/> 02  Why the pier/);
    assert.ok(back.semantics.some(item => /Sorter.*Slide 2 of 6.*Why the pier/.test(item.label)));
    if (profile === 'ansi') assert.match(decodeCP437(Buffer.from(back.wireBase64,'base64')),/Slide sorter/);
  }
});
