// The optional offline page owns the file picker. The embedded Studio
// gallery and ordinary terminal callers never receive a filesystem handle.
import {tools,shortcuts} from './desk.js';

export function connectPage(desk,dispatch,invalidate) {
  const bar=typeof document==='object' && document.querySelector('#game-tools');
  if (!bar) return;
  const file=bar.querySelector('input'),picker=bar.querySelector('select');
  const controls=new AbortController(),{signal}=controls;
  const focus=()=>document.querySelector('canvas').focus({preventScroll:true});
  picker.replaceChildren(...tools.map((name,i)=>new Option(name,shortcuts[i])));
  picker.addEventListener('change',()=>{dispatch(picker.value);focus();},{signal});
  const buttons=bar.querySelectorAll('button');
  for (const button of buttons) button.addEventListener('click',()=>{
    if (button.dataset.key==='open') {file.click();return;}
    dispatch(button.dataset.key);
    focus();
  },{signal});
  file.addEventListener('change',async()=>{
    const source=file.files?.[0],revision=desk.editor.revision;
    if (!source) return;
    file.value='';
    try {
      if (source.size>262144) throw RangeError('Oversized project');
      const text=await source.text();
      if (signal.aborted) return;
      desk.load(text,revision);
    } catch {desk.notice='Cannot read file. 256 KiB maximum';}
    if (!signal.aborted) {invalidate();focus();}
  },{signal});
  bar.hidden=false;
  return {
    download(data) {
      const link=document.createElement('a');
      link.href=URL.createObjectURL(new Blob([data],{type:'application/json'}));
      link.download='Skyglass-r'+desk.editor.revision+'.json';
      link.click();
      setTimeout(()=>URL.revokeObjectURL(link.href),5000);
    },
    render(compare) {
      picker.value=shortcuts[desk.tool];
      const play=bar.querySelector('[data-key="p"]');
      play.textContent=desk.play?'Pause':'Play';
      bar.querySelector('[data-key="v"]').setAttribute('aria-pressed',String(compare));
      bar.querySelector('[data-key="u"]').disabled=!desk.editor.canUndo;
      bar.querySelector('[data-key="y"]').disabled=!desk.editor.canRedo;
    },
    close() {controls.abort();bar.hidden=true;},
  };
}
