import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createElement as h,createView,Editor} from '@lowtolerance/taf';
import {Screen} from '@lowtolerance/taf/term/screen';

const utf8 = {width:'grapheme',encoding:'utf8'};
const classic = {...utf8,encoding:'cp437'};
const point = (line,column)=>({line,column});

for (const textProfile of [undefined,utf8,classic]) {
  test('Editor places source columns at whole clusters with '+(textProfile?.encoding ?? 'legacy')+' editing',async t=>{
    const view = createView(), screen = new Screen(24,4);
    t.after(()=>view.dispose());
    // One CJK code unit, two for the accent, five for the joined emoji.
    const line = '界e\u0301👩‍💻Z';
    for (const [column,at] of [[1,0],[2,1],[3,1],[4,3],[5,3],[6,3],[7,3],[8,3],[9,8],[10,9],[100,9]]) {
      let changed;
      const initialCursor = point(2,column), onChange = e=>{changed=e.value;};
      view.draw(screen,h(Editor,{id:'file-'+column,textProfile,defaultValue:'a\r\n'+line+'\rb',initialCursor,onChange}));
      assert.equal(screen.cursor.y,1);
      if (textProfile && column===9) assert.equal(screen.cursor.x,textProfile===classic?3:5);
      await view.dispatch({name:'char',ch:'!'});
      assert.equal(changed,'a\n'+line.slice(0,at)+'!'+line.slice(at)+'\nb');
      await view.dispatch({name:'z',ctrl:true});
      assert.equal(changed,'a\n'+line+'\nb');
    }
  });
}

test('Editor preserves an edited cursor across redraws and uses source coordinates on replacement',async t=>{
  const v = createView(), s = new Screen(24,4);
  t.after(()=>v.dispose());
  let value = 'hello\nworld';
  const draw = (initialCursor,props={}) => v.draw(s,h(Editor,{value,initialCursor,textProfile:utf8,
    onChange:e=>{value=e.value;},...props}));
  draw(point(1,1));
  assert.deepEqual(s.cursor,{x:0,y:0,visible:true});
  await v.dispatch({name:'char',ch:'!'});
  draw(point(2,3));
  assert.equal(value,'!hello\nworld');
  assert.deepEqual(s.cursor,{x:1,y:0,visible:true});
  await v.dispatch({name:'right'});
  s.resize(12,3);
  draw(point(2,3),{readOnly:true,textProfile:classic,maxLength:32});
  assert.deepEqual(s.cursor,{x:2,y:0,visible:true});
  value = 'new\ndocument';
  draw(point(2,3));
  assert.deepEqual(s.cursor,{x:2,y:1,visible:true});
  await v.dispatch({name:'char',ch:'!'});
  assert.equal(value,'new\ndo!cument');
});

test('Editor clips the initial location to normalized text and scrolls a focused reader',t=>{
  const view = createView(), screen = new Screen(4,2);
  t.after(()=>view.dispose());
  const draw = (id,initialCursor) => view.draw(screen,h(Editor,{id,readOnly:true,textProfile:utf8,
    initialCursor,defaultValue:'a\n\n123456\n',h:2}));
  draw('empty',point(2,99));
  assert.deepEqual(screen.cursor,{x:0,y:1,visible:true});
  draw('start',point(0,-4));
  assert.deepEqual(screen.cursor,{x:0,y:0,visible:true});
  draw('scroll',point(3,5));
  assert.deepEqual(screen.cursor,{x:3,y:1,visible:true});
  assert.equal(screen.ch.slice(4).join(''),'2345');
  draw('end',point(999,1));
  assert.deepEqual(screen.cursor,{x:0,y:1,visible:true});
  assert.equal(screen.ch.slice(4).join(''),'    ');
  for (const bad of [null,{},point(NaN,2),point(1,0.5),point(1,'1')])
    assert.throws(()=>draw('invalid',bad),/initialCursor/);
});
