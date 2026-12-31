import test from 'node:test';
import assert from 'node:assert/strict';
import {interfaceTheme,themes} from '@lowtolerance/taf';
import {assertCleanCapture} from '@lowtolerance/taf/testing';
import {runCapture} from '../src/testing/capture.js';

test('classic interface presets distinguish focus and selection without changing richer themes',()=>{
  for (const preset of ['ocean','amber','contrast']) {
    const theme=interfaceTheme({color:16},preset);
    assert.equal(interfaceTheme({color:256,encoding:'cp437'},preset),theme);
    assert.equal(interfaceTheme({color:256},preset),themes[preset]);
    assert.equal(interfaceTheme({color:'truecolor'},preset),themes[preset]);
    assert.equal(interfaceTheme({plain:true},preset),themes.mono);
    for (const {fg,bg} of Object.values(theme)) if (bg!==undefined) {
      assert.ok(bg<=7);
      assert.notEqual(fg,bg);
    }
    assert.notDeepEqual(theme.focus,theme.selected);
  }
  assert.throws(()=>interfaceTheme({},'missing'),RangeError);
});

for (const [name,key] of Object.entries({
  animation:'enter',catalog:'down',stepdeck:'right',reader:'n',workbench:'r',
})) test(name+' keeps controls and state across an ANSI palette change',async()=>{
  const {default:app}=await import('../examples/'+name+'/app.js');
  for (const profile of ['ansi','web']) {
    let wire,opening,edited;
    const capture=await runCapture(app,{profile,cols:80,rows:25,reducedMotion:true,seed:42},
      ({frame,semantics,wireBase64,exited},i)=>{
        if (exited) return;
        assert.ok(semantics.some(item=>item.focused));
        if (profile==='ansi' || i===1 || i===2) {
          assert.ok(frame.fg.every(c=>c>=-1 && c<=15));
          assert.ok(frame.bg.every(c=>c>=-1 && c<=7));
          assert.doesNotMatch(Buffer.from(wireBase64,'base64').toString('latin1'),/\x1b\[(?:\d+;)*(38|48);[25];/);
        } else assert.ok(frame.bg.some(c=>c>7));
        const body=frame.ch.join('');
        if (i===0) {
          opening=body;
          if (profile==='web') wire.caps.color=16;
          return {resize:[80,25]};
        }
        if (i===1) {
          assert.equal(body,opening);
          return {key};
        }
        if (i===2) {
          edited=body;
          assert.notEqual(edited,opening);
          if (profile==='web') wire.caps.color=256;
          return {resize:[80,25]};
        }
        assert.equal(body,edited);
        return {key:'escape'};
      },{open(host){
        wire=host;
        if (profile==='web') host.pixels={width:8,height:16};
      }});
    assertCleanCapture(capture);
    assert.equal(capture.exited,true);
  }
});
