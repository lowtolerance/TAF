import assert from 'node:assert/strict';
import test from 'node:test';
import {crc32,deflateSync,inflateSync} from 'node:zlib';
import {inspectImage} from '@lowtolerance/taf/ai/vision-image';

const magic=Buffer.from('89504e470d0a1a0a','hex');
function chunk(tag,data=[]) {
  const bytes=Buffer.alloc(data.length+12);
  bytes.writeUInt32BE(data.length);
  bytes.write(tag,4);
  bytes.set(data,8);
  bytes.writeUInt32BE(crc32(bytes.subarray(4,-4)),bytes.length-4);
  return bytes;
}

function png({w=1,h=1,type=2,depth=8,interlace=0,before=[],raw=[0,0,0,0],stream,after=[]}={}) {
  const header=Buffer.from([0,0,0,0,0,0,0,0,depth,type,0,0,interlace]);
  header.writeUInt32BE(w);
  header.writeUInt32BE(h,4);
  const compressed=stream??deflateSync(Buffer.from(raw));
  return Buffer.concat([magic,chunk('IHDR',header),...before,chunk('IDAT',compressed.subarray(0,2)),
    chunk('IDAT',compressed.subarray(2)),...after,chunk('IEND')]);
}

function rgb(input) {
  const bytes=Buffer.from(inspectImage(input).png);
  assert.equal(bytes[25],2);
  assert.equal(bytes.toString('ascii',37,41),'IDAT');
  return [...inflateSync(bytes.subarray(41,-16))];
}

test('all five PNG filter types reconstruct RGB bytes across scanlines and split chunks',()=>{
  const input=png({w:2,h:5,raw:[
    0, 1,2,3, 10,20,30,     // None
    1, 3,5,7, 7,15,23,      // Sub
    2, 2,2,2, 4,5,6,        // Up
    3, 1,1,1, 1,1,1,        // Average
    4, 1,1,1, 255,255,255   // Paeth plus modulo wrap
  ]});
  assert.deepEqual(rgb(input),[
    0,1,2,3,10,20,30, 0,3,5,7,10,20,30, 0,5,7,9,14,25,36,
    0,3,4,5,9,15,21, 0,4,5,6,8,14,20
  ]);
  const result=inspectImage(input);
  assert.deepEqual(inspectImage(result.png),result);
});

test('PNG inspection strips metadata, palette and hidden RGB before forwarding',()=>{
  const hidden=chunk('tEXt',Buffer.from('secret\0private words'));
  const expected=inspectImage({width:2,height:1,rgba:Uint8Array.of(0,0,0,255,85,0,0,255)});
  for (const input of [
    png({w:2,type:6,before:[hidden],raw:[0,93,77,88,0,170,0,0,128]}),
    png({w:2,type:3,before:[chunk('PLTE',[77,88,99,170,0,0]),chunk('tRNS',[0,128])],
      raw:[0,0,1],after:[hidden]}),
    png({w:2,before:[chunk('tRNS',[0,41,0,52,0,63])],raw:[0,41,52,63,85,0,0]})
  ]) assert.deepEqual(inspectImage(input),expected);
  assert.deepEqual(rgb(png({type:0,raw:[0,127]})),[0,127,127,127]);
  assert.deepEqual(rgb(png({type:0,before:[chunk('tRNS',[0,77])],raw:[0,77]})),[0,0,0,0]);
  assert.deepEqual(rgb(png({type:4,raw:[0,200,128]})),[0,100,100,100]);
});

test('ANSI 16 thumbnail respects cell aspect, spatial brightness and detached source bytes',()=>{
  const pixels=Uint8Array.of(0,0,0,255,255,255,255,255);
  const image=inspectImage({width:2,height:1,rgba:pixels});
  pixels.fill(0);
  assert.deepEqual(inspectImage(image.png),image);
  assert.match(image.summary,/2x1 landscape.*brightness 50%.*black, white.*Right half/);
  const {cols,rows,cells}=image.preview;
  assert.deepEqual([cols,rows,cells.length],[32,8,256]);
  assert.ok(cells.every((n,i)=>n===(i%cols<16 ? 0 : 15)));
  const portrait=inspectImage(png({type:0,h:2,raw:[0,255,0,0]}));
  assert.match(portrait.summary,/portrait.*Top half/);
  assert.equal(portrait.preview.cols,8);
  const square=inspectImage(png());
  assert.match(square.summary,/square/);
  assert.equal(square.preview.cols,16);
});

test('each thumbnail cell covers its whole region on downsampling',()=>{
  const rgba=new Uint8Array(64*64*4);
  for (let i=0;i<rgba.length;i+=4) rgba.set(i%8 ? [255,255,255,255] : [0,0,0,255],i);
  const {preview}=inspectImage({width:64,height:64,rgba});
  assert.ok(preview.cells.every(n=>n===7));
  for (const [width,height] of [[4096,1],[1,4096],[40,20],[240,160]]) {
    const {cols,rows,cells}=inspectImage({width,height,rgba:new Uint8Array(width*height*4)}).preview;
    assert.ok(cols>=1 && cols<=36 && rows>=1 && rows<=8);
    assert.ok(cells.every(n=>n>=0 && n<16));
  }
});

test('invalid dimensions, excess inflation, broken chunks and trailing data fail closed',()=>{
  const badCRC=png();
  badCRC[badCRC.length-1]^=1;
  const raw=Buffer.from([0,1,2,3]);
  for (const image of [
    null,{},'/tmp/picture.png',new Uint8Array(5242881),
    {width:1,height:1,rgba:[0,0,0,255]},{width:1,height:1,rgba:new Uint8Array(5)},
    {width:1.5,height:1,rgba:new Uint8Array(6)},png({w:0}),png({w:4097}),
    png({w:4096,h:257}),png({depth:16}),png({interlace:1}),png({raw:[5,1,2,3]}),
    png({raw:Buffer.alloc(128*1024)}),png({raw:[0,1,2]}),png({stream:raw}),
    png({stream:Buffer.concat([deflateSync(raw),deflateSync(raw)])}),
    png({type:3,raw:[0,0]}),png({type:3,before:[chunk('PLTE',[0,1,2])],raw:[0,1]}),
    png({before:[chunk('tRNS',[1,2])]}),png({after:[chunk('PLTE',[0,1,2])]}),
    png({before:[chunk('acTL')]}),png({after:[chunk('IHDR')]}),
    badCRC,png().subarray(0,-2),Buffer.concat([png(),Buffer.from('junk')])
  ]) assert.throws(()=>inspectImage(image),/Invalid or unsupported image/);
});

test('half-cell samples preserve contrasting scanlines in ANSI 16',()=>{
  const rgba=new Uint8Array(16*16*4);
  for (let y=0;y<16;y++) for (let x=0;x<16;x++)
    rgba.set(y%2 ? [255,255,255,255] : [0,0,0,255],(y*16+x)*4);
  const {preview}=inspectImage({width:16,height:16,rgba});
  assert.equal(preview.halves.length,16*16);
  assert.ok(preview.halves.every((n,i)=>n===(Math.floor(i/16)%2 ? 15 : 0)));
});
