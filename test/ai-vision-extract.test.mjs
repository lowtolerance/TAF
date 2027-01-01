import test from 'node:test';
import assert from 'node:assert/strict';
import childProcess from 'node:child_process';
import {extractPDF,readImageText} from '@lowtolerance/taf/ai/vision-extract';

// Two original text pages with a real cross-reference table.
function report() {
  const page = n=>'<</Type/Page/Parent 2 0 R/MediaBox [0 0 300 300]/Resources <</Font <</F1 3 0 R>>>>/Contents '+n+' 0 R>>';
  function body(text) {
    const line='BT /F1 16 Tf 20 250 Td ('+text+') Tj ET';
    return '<</Length '+line.length+'>>\nstream\n'+line+'\nendstream';
  }
  const objects=['<</Type/Catalog/Pages 2 0 R>>','<</Type/Pages/Kids [4 0 R 5 0 R]/Count 2>>',
    '<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>',page(6),page(7),body('East pier'),body('West pier')];
  let file='%PDF-1.4\n', xref='xref\n0 8\n0000000000 65535 f \n';
  objects.forEach((object,i)=>{
    xref+=String(file.length).padStart(10,'0')+' 00000 n \n';
    file+=(i+1)+' 0 obj\n'+object+'\nendobj\n';
  });
  return Buffer.from(file+xref+'trailer\n<</Size 8/Root 1 0 R>>\nstartxref\n'+file.length+'\n%%EOF\n');
}

// A five-by-seven stencil spelling HELLO. No external fonts or image assets.
function sign() {
  const glyphs={H:[17,17,17,31,17,17,17],E:[31,16,16,30,16,16,31],
    L:[16,16,16,16,16,16,31],O:[14,17,17,17,17,17,14]};
  const width=312,height=104,rgba=new Uint8Array(width*height*4).fill(255);
  for (const [i,letter] of [...'HELLO'].entries()) {
    for (const [row,bits] of glyphs[letter].entries()) {
      for (let col=0;col<5;col++) if (bits & (16>>col)) {
        for (let dy=0;dy<8;dy++) for (let dx=0;dx<8;dx++) {
          const offset=((24+row*8+dy)*width+24+(7*i+col)*8+dx)*4;
          rgba.fill(0,offset,offset+3);
        }
      }
    }
  }
  return {width,height,rgba};
}

test('extractors validate inputs, deadlines, page limits and abort before opening a tool',async t=>{
  const exec = t.mock.method(childProcess,'execFile',()=>assert.fail());
  const signal=AbortSignal.abort();
  await assert.rejects(readImageText(sign(),{signal}),{name:'AbortError'});
  await assert.rejects(extractPDF(report(),{signal}),{name:'AbortError'});
  for (const source of ['file.pdf',new Uint8Array(),Buffer.alloc(8*1024*1024+1)])
    await assert.rejects(extractPDF(source),TypeError);
  for (const maxPages of [0,33,1.5,'10'])
    await assert.rejects(extractPDF(report(),{maxPages}),RangeError);
  for (const timeoutMs of [0,60001,0.5,NaN])
    await assert.rejects(readImageText(sign(),{timeoutMs}),RangeError);
  await assert.rejects(readImageText(Buffer.from('fake.png')));
  assert.equal(exec.mock.callCount(),0);
});

test('extraction bounds text and strips terminal and direction controls',async t=>{
  let output;
  const exec=t.mock.method(childProcess,'execFile',(name,args,opts,done)=>{
    queueMicrotask(()=>done(null,Buffer.from(output)));
    return {};
  });
  output='header\r\nfirst\fsecond\tcolumn\x1b\x9b\u202etext';
  assert.equal(await extractPDF(report(),{timeoutMs:350}),'header\nfirst\nsecond\tcolumn   text');
  const [name,args,options]=exec.mock.calls[0].arguments;
  assert.equal(name,'pdftotext');
  assert.deepEqual(args.slice(-4),['-l','16','-','-']);
  assert.equal(options.timeout,350);
  assert.equal(options.maxBuffer,262144);
  output='a'.repeat(65537);
  await assert.rejects(extractPDF(report()),RangeError);
  output=Buffer.of(255);
  await assert.rejects(extractPDF(report()),/Invalid extraction output/);
  output='\n';
  await assert.rejects(extractPDF(report()),/No text/);
});

test('native failure, deadline and cancellation suppress private diagnostics and late results',async t=>{
  let finish;
  t.mock.method(childProcess,'execFile',(name,args,opts,done)=>{finish=done;return {};});
  const failed=extractPDF(report());
  finish(Error('private: example.pdf'));
  await assert.rejects(failed,{message:'Text extraction failed'});
  const slow=extractPDF(report());
  finish({killed:true});
  await assert.rejects(slow,{name:'TimeoutError'});
  const controller=new AbortController();
  const pending=readImageText(sign(),{signal:controller.signal});
  controller.abort();
  finish(null,Buffer.from('late text'));
  await assert.rejects(pending,{name:'AbortError'});
});

test('pdftotext reads the selected PDF pages via in-memory pipes',async t=>{
  try {
    assert.equal(await extractPDF(report(),{maxPages:1}),'East pier');
    assert.match(await extractPDF(report()),/^East pier\s+West pier$/);
  } catch (error) {
    if (error.code==='VISION_MISSING') return t.skip('Requires pdftotext');
    throw error;
  }
});

test('Tesseract reads real text from a generated RGBA sign',async t=>{
  try { assert.equal(await readImageText(sign()),'HELLO'); }
  catch (error) {
    if (error.code==='VISION_MISSING') return t.skip('Requires tesseract');
    throw error;
  }
});
