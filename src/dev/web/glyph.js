import {decodeCP437} from './cp437.js';

const el=id=>document.getElementById(id);
const slot=el('glyphSlot'), grid=el('pixels'), preview=el('glyphPreview');
const mode=el('glyphMode'), status=el('glyphStatus');
let original=new Uint8Array(4096), height=16;
original.set([0,0,0,126,255,129,129,255,153,153,129,255,126],35*height);
let bytes=original.slice();
for (let i=32;i<256;i++) {
  if (i===127) continue;
  slot.add(new Option(i+' · '+decodeCP437([i]),String(i)));
}
slot.value='35';

function paint() {
  const index=Number(slot.value);
  const fallback=decodeCP437([index]);
  const ctx=preview.getContext('2d');
  preview.height=height;
  ctx.fillStyle='#69ebcb';
  for (let i=0;i<height*8;i++) {
    const x=i%8,y=i>>3;
    const on=!!(bytes[index*height+y] & (128>>x));
    grid.children[i].setAttribute('aria-pressed',String(on));
    if (on) ctx.fillRect(x,y,1,1);
  }
  el('glyphFallback').textContent=fallback;
  const unsupported=mode.selectedIndex===3;
  preview.hidden=unsupported;
  preview.parentElement.hidden=unsupported;
  const payload=mode.selectedIndex>=2 ? 0 : Math.ceil(bytes.length/3)*4;
  el('glyphCost').textContent=unsupported ? 'Text only · no upload' :
    payload+' base64 bytes excluding commands';
}
function build() {
  grid.replaceChildren();
  for (let i=0;i<height*8;i++) {
    const button=document.createElement('button');
    const x=i%8,y=i>>3;
    button.setAttribute('aria-label','Column '+(x+1)+', row '+(y+1));
    button.onclick=()=>{
      bytes[Number(slot.value)*height+y]^=128>>x;
      paint();
    };
    grid.append(button);
  }
  paint();
}
el('glyphOpen').onclick=()=>el('glyph').showModal();
el('glyphClose').onclick=()=>el('glyph').close();
slot.onchange=mode.onchange=paint;
el('glyphUndo').onclick=()=>{
  const start=Number(slot.value)*height;
  bytes.set(original.subarray(start,start+height),start);
  paint();
};
el('glyphFile').onchange=async event=>{
  const file=event.target.files[0];
  if (!file) return;
  if (![2048,3584,4096].includes(file.size)) {
    status.textContent='Expected 2048, 3584 or 4096 bytes. Current edits retained.';
    return;
  }
  const data=await file.arrayBuffer();
  if (event.target.files[0]!==file) return;
  original=new Uint8Array(data);
  height=original.length/256;
  bytes=original.slice();
  status.textContent='8 × '+height+' · 256 glyphs · edits stay in this browser';
  el('glyphSave').disabled=false;
  build();
};
el('glyphSave').onclick=()=>{
  const link=document.createElement('a');
  link.href=URL.createObjectURL(new Blob([bytes]));
  link.download='edited.f'+String(height).padStart(2,'0');
  link.click();
  setTimeout(()=>URL.revokeObjectURL(link.href),1000);
};
build();
