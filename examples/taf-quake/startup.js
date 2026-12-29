// The lobby and the game are two independent waits. Never invent a percentage.
export function startup(panel,stage,back,retry,timeout=20000){
  let timer,phase='lobby';
  const mark=name=>performance.mark('taf-quake:'+name);
  function show(message){
    stage.textContent=message;
    panel.hidden=false;
    back.hidden=true;
    clearTimeout(timer);
    timer=setTimeout(()=>fail('Still waiting. Try opening Quake again.'),timeout);
  }
  function fail(message){
    clearTimeout(timer);
    stage.textContent=message;
    panel.hidden=false;
    back.hidden=false;
  }
  back.onclick=retry;
  show('Connecting to Nightline…');
  mark('client');
  return {
    connected(){mark('socket');show('Opening lobby…');},
    progress(message,ms){
      if(phase!=='game')mark('launch');
      phase='game';
      mark('stage:'+message);
      if(Number.isFinite(ms))performance.mark('taf-quake:server',{detail:{message,elapsedMs:ms}});
      show(message);
    },
    lobby(){phase='lobby';show('Opening lobby…');},
    paint(kind){
      if(kind!==phase)return;
      mark(kind==='lobby'?'lobby-painted':'frame-painted');
      phase='idle';
      clearTimeout(timer);
      panel.hidden=true;
    },
    fail,
  };
}
