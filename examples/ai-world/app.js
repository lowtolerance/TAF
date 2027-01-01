// Last Light. All progress belongs to this run. No network or disk writes.
import {pathToFileURL} from 'node:url';
import {createStoryWorld} from '@lowtolerance/taf/ai/world';
import {createInvocation} from '@lowtolerance/taf/host';
import {jsx} from '@lowtolerance/taf/jsx-runtime';
import {run} from '@lowtolerance/taf/ui';

const characters = [
  {id:'iva',name:'Iva',personality:'A curt tug skipper who counts every passenger.',
    goal:'Bring the night ferry home.',greeting:'One light short on the ferry. Count again.'},
  {id:'moss',name:'Moss',personality:'A gentle diver who gives wrecks pet names.',
    goal:'Keep divers clear of the wrecks.',greeting:'Hear that ticking? Old Molly lost another rivet.'},
  {id:'pip',name:'Pip',personality:'A young keeper who whistles in Morse.',
    goal:'Keep the lamp lit through dawn.',greeting:'I can see your window from up here. Wave!'}
];

const stations = [
  {id:'wharf',name:'Wharf',title:'Safe passage',objective:'Guide the ferry from Wharf.',channels:[2,4]},
  {id:'reef',name:'Reef',title:'Sunken bell',objective:'Warn the divers from Reef.',channels:[4,1]},
  {id:'tower',name:'Tower',title:'Second light',objective:'Relay the beacon from Tower.',channels:[5,3]}
];
const station = id=>stations.find(s=>s.id===id);
const events = [
  {id:'fog',title:'Sea smoke',description:'The ferry has lost the channel.',quest:'wharf',bonus:3},
  {id:'swell',title:'King tide',description:'A trawler drifts over the wreck.',quest:'reef',bonus:4},
  {id:'gale',title:'Squall',description:'The lamp is running on batteries.',quest:'tower',bonus:5}
];

// An opt-in fixture for the model protocol. It can propose flavor and a
// template from the supplied list. Only the host checks a transmission.
async function* scripted(messages) {
  const {action,choices} = JSON.parse(messages.at(-1).content);
  if (action==='talk') yield JSON.stringify({line:'Copy, Last Light. Three souls aboard. No engine.'});
  if (action==='offer') yield JSON.stringify({quest:choices[0],title:'The missing call'});
  if (action==='event') yield JSON.stringify({event:choices[0],description:'A flare burns beyond the jetty.'});
}

const ascii = value=>String(value).replace(/[^ -~]/gu,'?');
const clip = (value,width)=>value.length>width ? value.slice(0,width-3)+'...' : value;
const horizon = [
  '    .          *                 /\\                .         *      ',
  '          *               <---- [##] ---->               .          ',
  '                 |              |  |              |                 ',
  '           ______|___          /|__|\\         ____|__               ',
  '  ~~~    ~~\\________/~~    ___/______\\___   ~~\\____/~~     ~~~~~   '
];

export function createDemo({scriptedMode=false}={}) {
  const host = createInvocation({tenant:'demo',app:'last-light',user:'operator',generation:1});
  const world = createStoryWorld({
    id:'breakwater',seed:81,characters,events,
    quests:stations.map(({id,title,objective})=>({id,title,objective,required:2,reward:8})),
    enabled:scriptedMode,provider:scriptedMode ? scripted : undefined
  });
  const player = world.open(host.identity);
  const director = world.director(host.identity);
  let contact=0, site=0, channel=3, confirmDrop=false;
  let notice='T to talk or J to ask for a job.';
  let proof=0;

  async function onKey({key},context) {
    if (key.name==='f10') return context.exit();
    if (context && (context.cols<40 || context.rows<14)) return;
    const k = key.name==='char' ? key.ch.toLowerCase() : key.name;
    const state = player.read();
    const npc = state.characters[contact], q=state.quest;
    const owner = q && state.characters.find(c=>c.id===q.npc);
    const confirmed = confirmDrop;
    confirmDrop = false;
    if (k==='n') {
      contact = (contact+1)%state.characters.length;
      notice = 'On air with '+state.characters[contact].name+'.';
    } else if (k==='t') {
      await player.talk(npc.id,'What do you hear out there?');
      notice = npc.name+' is on the line.';
    } else if (k==='d') {
      await director.advance();
      notice = 'Dawn. A new tide report is in.';
    } else if (k==='j') {
      if (q) notice = 'Finish the current job first.';
      else {
        await player.offer(npc.id);
        notice = 'A to accept or X to pass.';
      }
    } else if (k==='a' && q?.status==='offered') {
      player.accept(q.id);
      notice = 'Tune to the target and press Space.';
    } else if (k==='x' && q) {
      if (q.status==='offered') {
        player.decline(q.id);
        notice = 'Job declined.';
      } else if (confirmed) {
        player.abandon(q.id);
        notice = 'You broke your promise to '+owner.name+'.';
      } else {
        confirmDrop = true;
        notice = 'Abandon this job? Press X again.';
      }
    } else if (k==='r' && q?.status==='ready') {
      if (q.npc!==npc.id) notice='N to call '+owner.name+' first.';
      else {
        player.turnIn(q.id);
        notice = npc.name+' paid '+q.reward+' credits.';
      }
    } else if (/^[1-3]$/.test(k)) {
      site = Number(k)-1;
      notice = 'Transmitting from '+stations[site].name+'.';
    } else if (k==='left' || k==='right') {
      channel = 1+(channel+(k==='left'?3:5))%5;
      notice = 'Dial set to channel '+channel+'.';
    } else if (k===' ' || k==='space') {
      if (q?.status!=='active') notice='You need an active job.';
      else if (stations[site].id!==q.template) notice='Out of range. Try '+station(q.template).name+'.';
      else if (channel!==stations[site].channels[q.progress]) notice='Only static. Check the target.';
      else {
        const next = director.progress(q.id,q.template,'signal-'+(++proof));
        notice = next.quest.status==='ready' ? 'R to report back to '+owner.name+'.' : 'First call heard. Tune again.';
      }
    }
  }

  function render({cols,rows}) {
    const {day,characters,event,credits,completed,quest:q} = player.read();
    const npc = characters[contact], issuer = q && characters.find(c=>c.id===q.npc);
    const target = q?.status==='active' ? station(q.template).channels[q.progress] : '-';
    const width = Math.min(78,cols);
    const pad = ' '.repeat(Math.floor((cols-width)/2));
    const lines = [];
    function line(text,fg=7,bg=0) {
      const content = clip(ascii(text),width);
      lines.push(jsx('text',{h:1,fg,bg,children:pad+content.padEnd(width)}));
    }
    if (cols<40 || rows<14) line('Resize to 40x14 | F10 exits',14);
    else {
      line(' LAST LIGHT   DAY '+day+'   '+credits+' cr   '+(scriptedMode?'SCRIPTED':'OFFLINE'),15,4);
      const sky = rows>=20 && cols>=68;
      const spare = rows-14-(sky ? 6 : 0);
      if (sky) {
        const water = event.id==='swell' ? '=' : '~';
        const air = event.id==='fog' ? ':' : event.id==='gale' ? '/' : '*';
        horizon.forEach((row,i)=>line(row.replaceAll('~',water).replaceAll('*',air),i===1?14:i===4?12:11));
        line('');
      }
      line(' '+event.title+'  /  '+station(event.quest).name+' +'+event.bonus+' cr',14);
      line(' '+event.description);
      if (spare>=2) line('');
      line(' '+npc.name+'  /  Trust '+npc.trust+'  /  Jobs '+completed,11);
      if (spare>=1) line(' '+npc.goal,7);
      const voice = ascii(npc.lastLine || npc.personality);
      const wrapAt = voice.length<=width-2 ? voice.length : (Math.max(0,voice.lastIndexOf(' ',width-2)) || width-2);
      line(' '+voice.slice(0,wrapAt),15);
      line(' '+voice.slice(wrapAt).trim(),15);
      if (spare>=3) line('');
      if (q) {
        line(' '+q.title+' / '+issuer.name+' / '+q.reward+' cr',14);
        line(' '+q.objective+' '+q.progress+'/'+q.required,7);
      } else {
        line(' No current job',14);
        line(' Two signals complete a job.');
      }
      if (spare>=4) line('');
      line(' '+stations.map(({name},i)=>(i===site?'>':' ')+(i+1)+' '+name).join('  '),11);
      const hint = q?.status==='offered' ? 'Offer pending' :
        q?.status==='ready' ? 'Return to '+issuer.name : 'Target '+target;
      const dial = [1,2,3,4,5].map(n=>n===channel?'#':n===target?'*':'-').join('');
      line(' Channel '+channel+' / '+hint+'  ['+dial+']',15);
      line(' '+notice,0,14);
      line(' N Contact  T Talk  J Job  D New day',15);
      line(' 1-3 Site  Left/Right Tune  Space Send',15);
      line(' A Accept X Pass/drop R Report F10 Quit',15,4);
    }
    return jsx('column',{children:lines});
  }

  return {read:player.read,render,onKey,dispose:host.dispose};
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  const demo = createDemo({scriptedMode:process.argv.includes('--scripted')});
  try { await run(demo.render,{onKey:demo.onKey}); }
  finally { demo.dispose(); }
}
