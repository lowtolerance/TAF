import {createShareLinks} from '../services/share.js';
import {createPageMidi} from './midi.js';

// The exported app gets a scoped input, never a browser device or access
// object. Keep the permission gesture separate from audio unlock and typing.
export function pageServices({part,window,document,signal,on,id,midi,share,wake,focus}) {
  const services={};
  if (midi) {
    const button=part('midi'), status=part('midi-status');
    if (button && status) {
      const input=createPageMidi({navigator:window.navigator,document,signal});
      const label=message=>{
        button.textContent=input.running?'Stop MIDI':'Enable MIDI';
        button.setAttribute('aria-pressed',String(input.running));
        status.textContent=message??(input.running?(input.service.connected?'Connected':'Waiting for a device'):'');
      };
      const off=input.service.subscribe(event=>{
        if (event.type==='connect'||event.type==='disconnect') label();
      });
      services.midi=input.service;
      button.parentElement.hidden=false;
      let generation=0;
      function reset() {
        generation++;
        input.stop();
        button.disabled=!input.supported;
        label(input.supported?'':'MIDI unavailable');
      }
      reset();
      // A page restored from history needs a new gesture, even if access
      // was pending or no devices were connected when it left.
      on(window,'pagehide',reset);
      on(button,'click',async event=>{
        if (input.running) { input.stop(); label(); focus(); return; }
        const current=generation;
        button.disabled=true;
        label('Requesting access');
        const pending=input.start(event);
        wake();
        const enabled=await pending;
        if (signal.aborted||generation!==current) return;
        button.disabled=false;
        label(enabled?undefined:'MIDI access unavailable');
        focus();
      });
      signal.addEventListener('abort',()=>{
        off();
        input.close();
        button.parentElement.hidden=true;
        status.textContent='';
      },{once:true});
    }
  }
  if (share) {
    const dialog=part('share');
    if (!dialog) return services;
    const field=part('link'), copy=part('copy'), send=part('send'), status=part('share-status');
    const {location,navigator}=window;
    let links;
    try { links=createShareLinks({app:id,baseURL:location.href}); }
    catch { links=createShareLinks({app:id}); }
    let generation=0;
    const current=n=>n===generation&&dialog.open&&!signal.aborted;
    on(dialog,'close',()=>{generation++; field.value=''; focus();});
    on(copy,'click',async()=>{
      const n=generation;
      field.select();
      try {
        await navigator.clipboard.writeText(field.value);
        if (current(n)) status.textContent='Copied';
      } catch { if (current(n)) status.textContent='Use Copy on the selected text.'; }
    });
    on(send,'click',async()=>{
      const n=generation;
      try { await navigator.share({url:field.value}); }
      catch (error) {
        if (current(n)&&error.name!=='AbortError') status.textContent='Use Copy instead.';
      }
    });
    signal.addEventListener('abort',()=>{
      if (dialog.open) dialog.close();
      field.value='';
    },{once:true});
    services.share=Object.freeze({
      read(validate){if (!signal.aborted) return links.read(location.hash,validate);},
      open(state){
        if (signal.aborted) return;
        const link=links.href(state);
        generation++;
        field.value=link;
        send.hidden=link.startsWith('#')||typeof navigator.share!=='function';
        status.textContent=link.startsWith('#')
          ? 'Append this fragment to a copy of the same page and reload.'
          : 'Anyone with this link can read the shared data.';
        if (!dialog.open) dialog.showModal();
        field.focus();
        field.select();
      },
    });
  }
  return services;
}
