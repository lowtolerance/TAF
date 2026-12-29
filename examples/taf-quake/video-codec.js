// One reference per viewer. Only an accepted write can advance the reference.
// Independent zlib streams preserve TAF's ability to shed frames under load.
import {deflate} from 'node:zlib';
import {promisify} from 'node:util';
import {motionEncode} from './motion.js';

const compress=promisify(deflate);
// Fit a typical 320x200 payload in one output chunk to avoid callbacks mid-frame.
const zlibOptions={level:1,chunkSize:65536};
const palette=768;

export function pixelEncoder({deltaPixels=false,refresh,compressDelta}={}) {
  const table=deltaPixels?new Int32Array(32768):undefined;
  let previous,sequence=0,revision;
  function reset() {
    previous=undefined;
    sequence=0;
  }
  // Called serially. Never retain a failed or skipped candidate as history.
  async function send(frame,write) {
    const {indexed,width,height}=frame;
    const current=refresh?.();
    const key=!deltaPixels || !previous || sequence>=89 || current!==revision ||
      previous.width!==width || previous.height!==height;
    let packet;
    if(key) {
      const header=Buffer.of(1,0,0,0,0);
      header.writeUInt16LE(width,1);
      header.writeUInt16LE(height,3);
      packet=Buffer.concat([header,await compress(indexed,zlibOptions)]);
    } else {
      const colors=indexed.subarray(0,palette);
      const image=indexed.subarray(palette);
      const base=previous.indexed.subarray(palette);
      const samePalette=colors.equals(previous.indexed.subarray(0,palette));
      if(image.equals(base)) {
        packet=samePalette ? Buffer.of(2,sequence+1,0)
          : Buffer.concat([Buffer.of(2,sequence+1,3),colors]);
      } else {
        let compressed;
        if(compressDelta){
          compressed=await compressDelta({image,base,width,height,colors:samePalette?null:colors});
        }else{
          const residual=motionEncode(image,base,width,height,table);
          const bytes=samePalette?residual:Buffer.concat([colors,residual]);
          compressed=await compress(bytes,zlibOptions);
        }
        packet=Buffer.concat([Buffer.of(2,sequence+1,samePalette?1:2),compressed]);
      }
    }
    if(write(packet)===false) return false;
    revision=current;
    sequence=key?0:sequence+1;
    if(deltaPixels) previous=frame;
    return true;
  }
  return {send,reset};
}
