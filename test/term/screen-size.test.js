import assert from 'node:assert/strict';
import test from 'node:test';
import {fileURLToPath} from 'node:url';
import {gzipSync} from 'node:zlib';
import {build} from 'esbuild';

// Same minimal ANSI consumer and budgets as the modular runtime check.
const root = fileURLToPath(new URL('../../',import.meta.url));
const contents = `
  import {Screen} from '@lowtolerance/taf/term/screen'
  import {makeCaps} from '@lowtolerance/taf/term/caps'
  const s = new Screen(80,25), caps = makeCaps('ansi')
  s.put(0,0,'Hello, Nightline!',{fg:11})
  process.stdout.write(caps.encode(s.render(caps)+'\\x1b[?25h'))
`;

test('minimal standalone ANSI screen stays within the 1.7 shipping budgets',async t=>{
  const {outputFiles,metafile} = await build({
    stdin:{contents,resolveDir:root},absWorkingDir:root,
    bundle:true,format:'esm',platform:'node',target:'node24',charset:'utf8',
    minify:true,metafile:true,write:false,
  });
  assert.equal(outputFiles.length,1);
  const bytes = outputFiles[0].contents;
  const gzip = gzipSync(bytes,{level:9}).length;
  t.diagnostic('ANSI screen '+bytes.length+' bytes, '+gzip+' gzip');
  assert.ok(bytes.length>0 && bytes.length<=17000,'screen exceeds 17000 bytes');
  assert.ok(gzip<=8000,'gzipped screen exceeds 8000 bytes');
  const [output] = Object.values(metafile.outputs);
  assert.ok(output.inputs['src/term/screen.js']?.bytesInOutput);
  for (const [file,info] of Object.entries(output.inputs)) {
    if (info.bytesInOutput && file!=='<stdin>') assert.match(file,/^src\/term\//);
  }
});
