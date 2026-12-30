import {copyFileSync,mkdirSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {buildEmbedded} from './compiler.mjs';
import {execFileSync} from 'node:child_process';

export const root=fileURLToPath(new URL('./',import.meta.url));
export const native=join(root,'esp32s3','main');
export const sources=['taf_native','taf_core','pedalboard','pedal_app','taf_presets','taf_shell'].map(n=>n+'.c');
const boards={
  rp2350:'rp2040:rp2040:rpipico2',
  stm32:'STMicroelectronics:stm32:Nucleo_64:pnum=NUCLEO_F411RE',
};
export const targets=['a2','a2-update','esp32s3','rp2350','stm32'];
export function build(target,port,run=execFileSync) {
  if (!targets.includes(target)) throw Error('Unknown board');
  if (port!==undefined && !/^(COM[1-9]\d*|\/dev\/[a-zA-Z0-9_.-]+)$/.test(port)) throw Error('Expected an explicit serial port');
  buildEmbedded();
  const dir=mkdtempSync(join(tmpdir(),'taf-board-'));
  let retain=false;
  try {
    if (Object.hasOwn(boards,target)) {
      const sketch=join(dir,'Panel'), fqbn=boards[target];
      mkdirSync(sketch);
      copyFileSync(join(root,'boards','Panel.ino'),join(sketch,'Panel.ino'));
      const headers=['portable_apps','taf_values','pedal_program','taf_shell','taf_presets','taf_core','taf_native','taf_panel','taf_ui','pedalboard','controls','raster','taf_font'];
      for (const f of [...sources,...headers.map(n=>n+'.h')]) copyFileSync(join(native,f),join(sketch,f));
      const output=join(dir,'out');
      run('arduino-cli',['compile','--fqbn',fqbn,'--output-dir',output,sketch],{stdio:'inherit'});
      if (port) run('arduino-cli',['upload','--fqbn',fqbn,'--port',port,'--input-dir',output,sketch],{stdio:'inherit'});
    } else {
      const defaults='sdkconfig.defaults'+(target==='a2-update'?';sdkconfig.a2;sdkconfig.update':target==='a2'?';sdkconfig.a2':'');
      const args=['-B',join(dir,'out'),'-DIDF_TARGET=esp32s3','-DSDKCONFIG='+join(dir,'sdkconfig'),'-DSDKCONFIG_DEFAULTS='+defaults];
      if (target==='a2-update') args.push('-DTAF_UPDATER=ON');
      const options={cwd:join(root,'esp32s3'),stdio:'inherit'};
      const idf=process.env.IDF_PATH ? [join(process.env.IDF_PATH,'tools','idf.py')] : [];
      const tool=idf.length?'python':'idf.py';
      run(tool,[...idf,...args,'build'],options);
      if (port) run(tool,[...idf,...args,'-p',port,'flash'],options);
    }
    retain=!port && run===execFileSync;
    if (retain) console.log('Firmware output',join(dir,'out'));
    return join(dir,'out');
  } finally { if (!retain) rmSync(dir,{recursive:true,force:true}); }
}
