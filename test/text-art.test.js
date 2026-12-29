import {test} from 'node:test';
import assert from 'node:assert/strict';
import {draw,createElement as h,prepareFrame} from '@lowtolerance/taf';
import {runApp} from '@lowtolerance/taf/runtime';
import {TerminalSession} from '@lowtolerance/taf/session';
import {makeCaps} from '@lowtolerance/taf/term/caps';
import {Screen,hex} from '@lowtolerance/taf/term/screen';
import {textArt,texture} from '@lowtolerance/taf/term/text-art';
import {MemoryTransport} from '@lowtolerance/taf/transport/memory';
import harborLights,{harborFrame} from '../examples/harbor-lights.js';

const classic=makeCaps('ansi'),modern=makeCaps('modern'),indexed=makeCaps('modern',{color:256});
test('subcell masks use terminal dot order and downgrade to CP437 halves',()=>{
  const sample=(x,y)=>Number(x<.5 ? y<.25 : y>.75);
  const glyph=(mask,fn,caps=modern)=>textArt(1,1,caps).layer(fn,{mask}).frame.ch[0];
  assert.equal(glyph('braille',sample),'⢁');
  for (const [index,bit] of [1,8,2,16,4,32,64,128].entries())
    assert.equal(glyph('braille',(x,y)=>Number(Math.floor(y*4)*2+Math.floor(x*2)===index)).charCodeAt(0),0x2800+bit);
  assert.equal(glyph('quadrants',(x,y)=>Number((x<.5)===(y<.5))),'▚');
  assert.equal(glyph('half',(_,y)=>Number(y<.5)),'▀');
  assert.equal(glyph('braille',(_,y)=>Number(y>=.5),classic),'▄');
  assert.equal(glyph('quadrants',()=>1,classic),'█');
});

test('ink is fitted before drawing and classic paper stays in the dark bank',()=>{
  const rgb=hex('5fafff');
  for (const [caps,ink] of [[classic,14],[indexed,75],[modern,rgb]]) {
    const art=textArt(2,1,caps);
    art.layer(x=>x/2+.25,{ink:[hex('3179c5'),rgb],paper:13});
    assert.equal(art.frame.fg[1],ink);
    if (caps===classic) assert.ok(art.frame.bg[1]<8);
  }
  assert.equal(textArt(1,1,classic).layer(()=>1,{ink:13}).frame.fg[0],13);
});

test('light and shade affect both density and ink, with no change outside radius',()=>{
  const row=textArt(5,1,modern).layer(()=>.5,{ink:[hex('000000'),hex('ffffff')],
    lights:[{x:.5,y:.5,radius:1},{x:4.5,y:.5,radius:1,strength:-1}]}).frame;
  assert.equal(row.ch.join(''),'█▒▒▒ ');
  assert.equal(row.fg[0],hex('ffffff'));
  assert.notEqual(row.fg[1],row.fg[0]);
});

test('dither is stable by default and time-varying only by request',()=>{
  const draw=(atMs,dither,mode)=>textArt(4,4,modern,{atMs,mode}).layer(()=>.125,{dither}).frame.ch;
  const a=draw(0,'spatial');
  assert.equal(a.filter(g=>g==='░').length,8);
  assert.deepEqual(draw(125,'spatial'),a);
  assert.notDeepEqual(draw(125,'temporal'),a);
  assert.deepEqual(draw(125,'temporal','reduced'),a);
  assert.deepEqual(draw(125,'temporal','off'),a);
});

test('texture, parallax and particle layers can be clipped and scrubbed without losing phase',()=>{
  const t=texture(-3,5,223);
  assert.ok(Math.abs(t-texture(-3.0001,5,223))<1e-6);
  const clip={x:3,y:2,w:9,h:5};
  function paint(atMs,clip) {
    return textArt(20,11,modern,{atMs})
      .layer((x,y)=>texture(x,y,223),{dx:-2,dy:.5,dither:'spatial',clip})
      .particles({count:50,seed:36,dx:.3,dy:-.1,clip}).frame;
  }
  const full=paint(1840),part=paint(1840,clip);
  assert.notDeepEqual(full.ch,paint(2110).ch);
  assert.deepEqual(full.snapshot(),paint(1840).snapshot());
  for (let y=0;y<11;y++) for (let x=0;x<20;x++) {
    if (x>=3 && x<12 && y>=2 && y<7) assert.deepEqual(part.get(x,y),full.get(x,y));
    else assert.equal(part.coverage[y*20+x],0);
  }
  const coords=[];
  textArt(1,1,modern,{atMs:250}).layer((...p)=>{coords.push(p);return null;},{dx:2,dy:-4});
  assert.deepEqual(coords,[[0,1.5,250]]);
});

test('decorative layers preserve clipped wide pairs and settle transitions in static mode',()=>{
  const art=textArt(6,1,modern);
  art.type.label(0,0,6,'海  海');
  art.layer(()=>1,{clip:{x:1,w:4}}).particles({count:100,clip:{x:1,w:4}});
  assert.deepEqual(art.frame.ch,['海','','.','.','海','']);
  const next=textArt(6,1,{...modern,reducedMotion:true},{atMs:1300});
  assert.equal(next.atMs,0);
  next.type.label(0,0,6,'Harbor');
  assert.deepEqual(next.transitionFrom(art.frame,0),next.frame.snapshot());
  prepareFrame(art.transitionFrom(next.frame,.5));
  const plain=textArt(40,3,{...modern,plain:true},{atMs:10});
  plain.layer(()=>assert.fail('decorative work')).particles();
  assert.ok(!plain.frame.coverage.some(Boolean));
  plain.type.label(1,1,8,'Harbor',{fg:13});
  assert.equal(plain.frame.get(1,1).fg,-1);
});

test('bounded, synchronous inputs and valid terminal cells',()=>{
  assert.throws(()=>textArt(1024,257),RangeError);
  assert.throws(()=>texture(1,1,-1),RangeError);
  assert.throws(()=>textArt(1,1,classic,{atMs:NaN}),RangeError);
  const art=textArt(10,10,modern);
  for (const options of [{dx:Infinity},{clip:{w:-1}},{ink:[-1,15]},
    {lights:[{x:0,y:0,radius:0}]},{lights:Array(17)}])
    assert.throws(()=>art.layer(()=>1,options),RangeError);
  assert.throws(()=>art.layer(async()=>0),TypeError);
  assert.throws(()=>art.particles({glyph:'\x1b'}),TypeError);
  assert.throws(()=>art.particles({glyph:'海'}),TypeError);
  assert.throws(()=>art.particles({count:1025}),RangeError);
  art.frame.resize(4,1);
  assert.throws(()=>art.layer(()=>1),RangeError);
});

for (const caps of [classic,indexed,modern,makeCaps('web',{kittyGraphics:true,sixel:true})]) {
  test(caps.name+' '+caps.color+' uses only terminal cells at phone and desktop sizes',()=>{
    for (const [w,hgt] of [[40,13],[80,24]]) {
      const screen=new Screen(w,hgt);
      const send=ms=>{
        const frame=harborFrame(w,hgt,caps,ms,'full',true);
        prepareFrame(frame);
        if (caps===classic) assert.equal(caps.decode(caps.encode(frame.ch.join(''))),frame.ch.join(''));
        if (caps.color!=='truecolor') assert.ok([...frame.fg,...frame.bg].every(c=>c<caps.color));
        draw(screen,h('surface',{frame}));
        return caps.decode(caps.encode(screen.render(caps)));
      };
      const first=send(0);
      assert.match(first,/H A R B O R/);
      assert.doesNotMatch(first,/\x1b(?:_|P|\])/);
      assert.equal(send(0),'');
      assert.ok(send(500).length>0);
    }
  });
}

test('the example mounts in runView, supports keyboard exit and supplies reader text',async()=>{
  for (const plain of [true,false]) {
    const wire=new MemoryTransport({cols:40,rows:14,caps:modern});
    const session=new TerminalSession(wire,{plain});
    try {
      const result=runApp(session,harborLights);
      wire.send(Buffer.from('bq'));
      await result;
      const output=Buffer.concat(wire.take()).toString();
      assert.match(output,plain ? /Cape Henry lighthouse/ : /H A R B O R/);
      assert.doesNotMatch(output,/\x1b(?:_|P|\])/);
    } finally {session.close();}
  }
});
