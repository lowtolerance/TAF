import {setTimeout as wait} from 'node:timers/promises';
import {openPreviewSession} from '@lowtolerance/taf/dev';
import {deviceKey} from '@lowtolerance/taf/embedded';
import {panel,pack,encodeGrid,reports,KEY,RESYNC,DELTA} from './protocol.mjs';

// Only one frame in flight. Returning a pending promise to the development
// worker lets TerminalSession coalesce newer draws, including during retries.
export function panelLink({send,key,fail,timeout=1000}) {
  let closed=false,previous,visible,seq=0,deadline,pending;
  function close(reason) {
    if (closed) return;
    closed=true;
    clearTimeout(deadline);
    pending?.reject(reason ?? Error('Panel closed'));
    pending=undefined;
  }
  function transmit(bytes) {
    clearTimeout(deadline);
    deadline=setTimeout(retry,timeout);
    try { send(bytes); }
    catch (e) { close(e); fail(e); }
  }
  function retry() {
    if (!pending) return;
    if (++pending.retries>3) {
      const error=Error('No display acknowledgement after three retries');
      close(error);
      fail(error);
      return;
    }
    pending.delta=false;
    transmit(encodeGrid(pending.grid,undefined,seq));
  }
  function push(grid,full=false) {
    const next=(seq+1)&65535;
    const bytes=encodeGrid(grid,full?undefined:previous,next);
    if (!bytes) return;
    seq=next;
    const slot=Promise.withResolvers();
    pending={...slot,grid,retries:0,delta:bytes[3]===DELTA};
    transmit(bytes);
    return slot.promise;
  }
  const input=reports((type,id,control)=>{
    if (closed) return;
    if (type===KEY) {
      if (id===visible) key(deviceKey(control));
    } else if (type===RESYNC) {
      visible=undefined;
      // Coalesce repeated reset requests. An outstanding full frame already
      // repairs a reboot. If that frame was lost the timeout sends it again.
      if (pending?.delta) retry();
      else if (!pending && previous) push(previous,true).catch(()=>{});
    } else if (pending && id===seq) {
      clearTimeout(deadline);
      previous=pending.grid;
      visible=id;
      pending.resolve();
      pending=undefined;
    }
  });
  return {
    input,close,
    async present(frame) {
      const grid=pack(frame);
      // An unsolicited resync may have started while the worker was idle.
      while (pending) await pending.promise;
      if (closed) throw Error('Panel closed');
      await push(grid);
    },
  };
}

export async function runPanel({entry,input,output,signal,timeout}) {
  const abort=new AbortController();
  const combined=signal ? AbortSignal.any([abort.signal,signal]) : abort.signal;
  let session,readyAt=0;
  const fail=error=>abort.abort(error);
  const end=()=>fail(Error('Panel disconnected'));
  // A single USB read may contain both the first ACK and a button press.
  // The preview handle resolves just after that ACK, so bridge the gap.
  const early=[];
  const link=panelLink({
    send:bytes=>output.write(bytes), fail, timeout,
    key(event) {
      if (session) session.key(event);
      else if (early.length<8) early.push(event);
    },
  });
  const cancel=()=>link.close(combined.reason);
  combined.addEventListener('abort',cancel,{once:true});
  input.on('data',link.input).on('end',end).on('error',fail);
  output.on('error',fail);
  const {cols,rows,display,reducedMotion}=panel;
  try {
    session=await openPreviewSession({entry,cols,rows,display,reducedMotion,signal:combined,
      async onFrame({frame}) {
        const remaining=readyAt-performance.now();
        if (remaining>0) await wait(Math.ceil(remaining),undefined,{signal:combined});
        readyAt=performance.now()+1000/display.maxFPS;
        await link.present(frame);
      }});
    for (const event of early) session.key(event);
    const {error}=await session.finished;
    if (error) throw Error(error);
  } catch (error) {
    throw combined.reason ?? error;
  } finally {
    combined.removeEventListener('abort',cancel);
    input.off('data',link.input).off('end',end).off('error',fail);
    output.off('error',fail);
    link.close();
    await session?.close();
  }
}
