import test from 'node:test';
import assert from 'node:assert/strict';
import {createView} from '@lowtolerance/taf/ui';
import {Screen} from '@lowtolerance/taf/term/screen';
import {createDemo} from '../examples/ai-world/app.js';

function launch(t,cols,rows,scriptedMode=false) {
  const demo = createDemo({scriptedMode});
  t.after(demo.dispose);
  const screen = new Screen(cols,rows);
  const view = createView({onKey:demo.onKey});
  t.after(()=>view.dispose());
  function draw() {
    screen.clear();
    view.draw(screen,demo.render(screen));
    const frame = screen.ch.join('');
    assert.match(frame,/^[ -~]*$/);
    assert.ok([...screen.fg,...screen.bg].every(color=>color>=-1 && color<=15));
    return frame;
  }
  async function press(name) {
    await view.dispatch(name.length===1 ? {name:'char',ch:name} : {name});
    return draw();
  }
  draw();
  return {read:demo.read,draw,press,screen};
}

for (const [cols,rows] of [[40,14],[80,25]]) {
  test('Last Light completes a two-signal radio shift on ANSI 16 at '+cols+'x'+rows,async t=>{
    const {draw,press,read} = launch(t,cols,rows);
    assert.match(draw(),/LAST LIGHT.*OFFLINE.*Trust.*J Job.*F10 Quit/);
    const initial = read();
    assert.match(await press('n'),/Moss/);
    await press('t');
    assert.ok(read().characters[1].lastLine);
    await press('j');
    assert.match(draw(),/Offer pending/);
    assert.equal(read().quest.status,'offered');
    const {template,reward} = read().quest;
    const station = {wharf:1,reef:2,tower:3}[template];
    const startingTrust = read().characters[1].trust;
    await press('a');
    await press(String(station%3+1));
    assert.match(await press(' '),/Out of range/);
    await press(String(station));
    assert.match(await press(' '),/Only static/);
    assert.equal(read().quest.progress,0);
    for (let sent=0;sent<2;sent++) {
      const [,channel,target] = draw().match(/Channel (\d) \/ Target (\d)/);
      const distance = (Number(target)-Number(channel)+5)%5;
      for (let i=0;i<distance;i++) await press('right');
      await press(' ');
      assert.equal(read().quest.progress,sent+1);
    }
    assert.equal(read().quest.status,'ready');
    await press('n');
    assert.match(await press('r'),/call Moss/);
    assert.equal(read().credits,initial.credits);
    await press('n');
    await press('n');
    assert.match(await press('r'),/Moss paid/);
    await press('r');
    assert.equal(read().credits,initial.credits+reward);
    assert.equal(read().completed,initial.completed+1);
    assert.ok(read().characters[1].trust>startingTrust);
    await press('d');
    assert.equal(read().day,initial.day+1);
    assert.match(draw(),/Dawn/);
  });
}

test('Last Light scripted proposals remain optional and dropping a job takes two presses',async t=>{
  const {draw,press,read,screen} = launch(t,80,25,true);
  assert.match(draw(),/SCRIPTED/);
  assert.match(await press('t'),/Three souls/);
  assert.match(await press('j'),/The missing call/);
  await press('x');
  assert.equal(read().quest,null);
  await press('j');
  await press('a');
  assert.match(await press('x'),/Press X again/);
  assert.equal(read().quest.status,'active');
  await press('x');
  assert.equal(read().quest,null);
  assert.equal(read().credits,0);
  assert.match(await press('d'),/A flare burns/);
  for (const [width,height] of [[68,20],[70,21],[40,14],[80,25]]) {
    screen.resize(width,height);
    assert.match(draw(),/F10 Quit/);
  }
});
