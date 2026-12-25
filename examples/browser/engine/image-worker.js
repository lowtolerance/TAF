import {parentPort} from 'node:worker_threads';
import {decodeImage} from './image.js';

parentPort.on('message',({id,bytes,want})=>{
  try {
    const {width,height,cols,rows,data} = decodeImage(bytes,want);
    parentPort.postMessage({id,image:{width,height,cols,rows,data}},[data.buffer]);
  } catch (error) { parentPort.postMessage({id,error:String(error.message)}); }
});
