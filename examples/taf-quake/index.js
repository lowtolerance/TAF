import {createService} from './service.js';
export {touchKeys,multiTouch} from './input.js';

const games={
  1:{rule:'solo'}, 2:{rule:'solo',resume:true}, 3:{rule:'dm'},
  4:{rule:'coop'}, 5:{rule:'team',team:1}, 6:{rule:'team',team:2}
};

function lobby(session,game,views,selected,sharing,message,rooms,board) {
  const {screen,cols,rows}=session;
  screen.clear({bg:0});
  screen.hideCursor();
  const wide=cols>=44 && rows>=16;
  const width=Math.min(54,cols);
  const x=Math.floor((cols-width)/2);
  let y=Math.max(0,Math.floor((rows-(wide?16:10))/2));
  function line(text,fg=7) {
    if(y<rows) screen.put(x,y++,text.slice(0,width),{fg,bg:0});
  }
  if(cols<25||rows<10) {
    line('Resize to 25 x 10',14);
    line('Q  Leave',15);
  } else {
    const player=views[selected];
    const seats=game.occupied()+'/'+game.capacity;
    const [dm,coop,team]=rooms;
    if(board>=0){
      const room=rooms[board];
      line('MATCHES / '+['DEATHMATCH','CO-OP','TEAMS'][board],14);
      line(room.map+'   '+room.playing+' live  '+room.held+' held',15);
      if(room.next)line('Next '+room.next+(room.seconds===null?'':' in '+room.seconds+'s'),6);
      line('FRAGS   SHARED VIEWS',8);
      const scores=room.scores;
      if(!scores.length)line('No shared views',7);
      const count=Math.max(1,rows-y-2);
      const start=Math.max(0,scores.findIndex(p=>p.slot===player?.slot)-count+1);
      for(const p of scores.slice(start,start+count)){
        const active=p.slot===player?.slot;
        line((active?'> ':'  ')+String(p.frags??'-').padStart(4)+'  '+p.name+
          (board===2?(p.team===1?' RED':' BLUE'):'')+'  '+p.viewers+' watching',active?14:7);
      }
      line('Arrows select / W watch',6);
      line('B Next board   Q Lobby',15);
      session.flush();
      return;
    }
    if(wide) {
      line('TAF / 1.7     QUAKE'+'              '+seats+' PLAYING',14);
      line('='.repeat(width),8);
      line('CAMPAIGN',6);
      line('  1   New game         2   Resume checkpoint',15);
      line('');
      line('MULTIPLAYER',6);
      line('  3   Deathmatch '+dm.playing+'     4   Cooperative '+coop.playing,15);
      line('  5   Red team         6   Blue team   '+team.playing+' live',15);
      line('');
      line('  S   Share my multiplayer view     '+(sharing?'ON':'OFF'),sharing?10:7);
      line(player?'  W   Watch '+player.name+'   /   '+player.rule+'  [arrows]':'  W   No live views',player?14:8);
      line('='.repeat(width),8);
      line('WASD move   F fire   Space jump   Tab scores',7);
      line('F5 save   F9 load   Q back   P / F view size',7);
    } else {
      line('TAF-QUAKE    '+seats+' live',14);
      line('1 New       2 Resume',15);
      line('3 DM '+dm.playing+'     4 Co-op '+coop.playing,15);
      line('5 Red       6 Blue',15);
      line('S Share match  '+(sharing?'ON':'OFF'),10);
      line(player?'W Watch '+player.name:'W No live views',6);
      line('WASD / F fire / Space',7);
      line('F5 save  F9 load  Q back',7);
    }
    line(message||'B Scores   Q Exit',14);
  }
  session.flush();
}

// The host retains the session. Return to the parent application without
// closing its transport, attaching another listener or reading ahead.
export async function createQuake(options) {
  const game=await createService(options);
  async function run(session,caller) {
    let share=false,selected=0,message='',board=-1;
    const signal=AbortSignal.any([game.signal,session.signal]);
    try {
      while(!signal.aborted) {
        if(game.canResume(caller)){
          try{
            const result=await game.play(session,caller,{rejoin:true});
            message=result.message;
          }catch(error){
            if(signal.aborted)break;
            options.log?.(String(error));
            message='Rejoin unavailable';
          }
          caller.lobby?.();
          continue;
        }
        const rooms=game.standings(caller);
        const views=board<0?game.list(caller):rooms[board].scores;
        if(selected>=views.length) selected=0;
        lobby(session,game,views,selected,share,message,rooms,board);
        const key=await session.key(1000,signal);
        if(!key || key.phase==='release') continue;
        const ch=key.ch?.toLowerCase();
        if(ch==='q'||key.name==='escape'){
          if(board<0)return;
          board=-1;selected=0;message='';continue;
        }
        if(ch==='b'){
          board=board===rooms.length-1?-1:board+1;
          selected=0;message='';continue;
        }
        if(session.cols<25||session.rows<10) continue;
        if(ch==='s') {share=!share;continue;}
        if(views.length && ['left','right','up','down'].includes(key.name)) {
          selected=(selected+(['left','up'].includes(key.name)?-1:1)+views.length)%views.length;
          continue;
        }
        const watch=ch==='w'&&views[selected];
        if(!watch&&!Object.hasOwn(games,ch)) continue;
        board=-1;
        lobby(session,game,views,selected,share,'Connecting...',rooms,board);
        try {
          const result=watch ? await game.watch(session,caller,watch.slot)
            : await game.play(session,caller,{...games[ch],share});
          message=result.message;
          caller.lobby?.();
        } catch(error) {
          if(signal.aborted) break;
          options.log?.(String(error));
          caller.lobby?.();
          message=['Already playing','All seats occupied','Viewer limit reached','View unavailable']
            .includes(error.message)?error.message:'Game unavailable';
        }
      }
    } catch(error) {if(!signal.aborted) throw error;}
    finally {
      if(!session.closed) {
        session.screen.clear();
        session.flush();
      }
    }
  }
  return {...game,run};
}
