import {pixelDecoder} from './web-pixels.js';

// The page permits only one decode at a time. Keep the prediction base
// here and transfer a separate presentation copy back to the page.
const decode=pixelDecoder({viewer:true});
self.onmessage=async({data:{bytes,spare}})=>{
  try{
    const frame=await decode(bytes);
    const indexed=spare?.length===frame.indexed.length?spare:new Uint8Array(frame.indexed.length);
    indexed.set(frame.indexed);
    self.postMessage({...frame,indexed},[indexed.buffer]);
  }catch{
    self.postMessage(null);
  }
};
