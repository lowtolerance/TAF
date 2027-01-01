// Each viewer chooses a body independently. Never retain solver handles between
// frames. A body can vanish during a reset, a terrain edit or a replay seek.
const scope=bay=>(bay.silkworks?'silkworks':bay.skyline?'skyline':bay.undertow?'undertow':bay.yard?'foundry':bay.ride?'rally':bay.course?'breach':'lab')+bay.dimensions;

export function selectedBody(bay,player,bodies=bay.world.bodies) {
  const current=player.inspectScope===scope(bay) && bodies.find(body=>body.id===player.inspectId);
  if(current) return current;
  // Replays rebuild seat objects. Match the stable seat id in either view.
  if(bay.skyline) for(const [seat,pilot] of bay.pilots) if(seat.id===player.id) return pilot.body;
  if(bay.ride) for(const [seat,car] of bay.cars) if(seat.id===player.id) return car.body;
  return bodies.find(body=>body.type==='dynamic') || bodies[0];
}

// Apply at the centre of mass. Bound the added speed on each axis so holding
// J cannot build up an arbitrarily large launch velocity.
export function impulseBody(bay,id) {
  const body=bay.world.bodies.find(body=>body.id===id);
  if(body?.type!=='dynamic' || typeof body.applyImpulse!=='function') return false;
  const velocity=body.velocity;
  const impulse=body.position.map((value,i)=>{
    const sign=i===1 || value<0?1:-1;
    const speed=Math.min([4,6,2][i],Math.max(0,12-sign*velocity[i]));
    return sign*body.mass*speed;
  });
  if(!impulse.some(Boolean)) return false;
  body.applyImpulse(impulse);
  return true;
}

export function inspectInput(key,bay,player) {
  if(key==='i') player.inspect=!player.inspect;
  else if(!player.inspect || !['[',']','j'].includes(key)) return false;
  if(!player.inspect) return true;
  const bodies=bay.world.bodies;
  let body=selectedBody(bay,player,bodies);
  if(body && (key==='['||key===']')) {
    const next=bodies.indexOf(body)+(key==='['?-1:1);
    body=bodies[(next+bodies.length)%bodies.length];
  }
  player.inspectId=body?.id;
  player.inspectScope=scope(bay);
  if(key==='j' && !player.replay && !impulseBody(bay,body?.id))
    player.notice=body?.type==='dynamic'?'Push at speed limit':'Select a dynamic body';
  return true;
}

const number=value=>Number(value.toFixed(1));
const vector=values=>values.map(number).join('/');
function motorReading(joints,body) {
  // Resolve from the displayed joints so a replay shows the recorded drive.
  const links=joints.filter(j=>(j.a===body || j.b===body) && j.motor!==undefined);
  const joint=links.find(j=>j.motor) || links[0];
  if(!joint) return;
  const {motor,type}=joint;
  if(!motor) return {type,target:'off'};
  const unit=type==='hinge'?'rad':'m';
  const target=motor.velocity!==undefined?motor.velocity+' '+unit+'/s':motor.position+' '+unit;
  return {type,target};
}
function read(bay,player) {
  const {world}=bay, body=selectedBody(bay,player);
  const {contacts,tick,joints}=world;
  const start=contacts.filter(c=>c.type==='start').length;
  const name=body && (bay.pieces.get(body) || body.shape);
  const car=bay.ride && [...bay.cars.values()].find(c=>c.body===body);
  const wheels=car && car.wheels.filter(w=>w.grounded).length+'/'+car.wheels.length;
  const mm=car && Math.round(car.compression*1000);
  const motor=motorReading(joints,body);
  return {body,name,tick,start,end:contacts.length-start,joints:joints.length,wheels,mm,motor};
}

export function describeInspector(bay,player) {
  if(!player.inspect) return '';
  const {body,name,tick,start,end,joints,wheels,mm,motor}=read(bay,player);
  const detail=body?'Body '+body.id+', '+body.type+' '+body.shape+
    (name!==body.shape?' ('+name+')':'')+(body.sleeping?', sleeping':'')+
    '. Layer '+body.layer+'. Material '+body.material+'. '+(body.sensor?'Sensor':'Solid')+
    (motor?'. '+(motor.type==='hinge'?'Hinge':'Slider')+' motor '+motor.target:'')+
    '. Position '+body.position.map(number).join(', ')+
    ' metres. Velocity '+body.velocity.map(number).join(', ')+' metres per second.':'No bodies.';
  return 'Inspector. Tick '+tick+'. '+detail+' Contacts '+start+' started, '+end+' ended. Joints '+joints+
    (wheels?'. Wheels grounded '+wheels+'. Mean compression '+mm+' millimetres':'')+
    '. Brackets select a body. '+(player.replay?'':'J pushes a dynamic body. ')+'I closes the inspector.';
}

// Use the same instrument readings in the 40-column view and pixel panel.
// The + and - counts are contact transitions during the latest solver tick.
export function inspectorRows(bay,player,width) {
  const {body,name,tick,start,end,joints,wheels,mm,motor}=read(bay,player);
  const wide=width>=72;
  const id=body?'#'+body.id+' '+name.toUpperCase():'NO BODY';
  const shape=body && body.shape.toUpperCase();
  const title=id+(wide && body?(name!==body.shape?' '+shape:'')+
    '  '+body.type.toUpperCase()+(body.sleeping?' ASLEEP':''):'');
  const events=wide?'TICK '+tick+'   CONTACTS +'+start+' -'+end+'   JOINTS '+joints:
    'T'+tick+' C+'+start+'-'+end+' J'+joints;
  const pos=body?(wide?'POS ':'P')+vector(body.position):'';
  const vel=body?(wide?'   VEL ':'  V')+vector(body.velocity):'';
  const units=wide && body?'   M/S':'';
  const suspension=wheels?'  '+wheels+' WHEELS '+mm+' MM':'';
  if(bay.yard && body) {
    const surface=(wide?'LAYER ':'L')+body.layer+' '+body.material.toUpperCase()+
      (body.sensor?' SENSOR':' SOLID');
    const values=(wide?pos+vel+units+'   ':shape+' ')+surface;
    const drive=motor?' '+(wide?motor.type.toUpperCase()+' ':'')+'MOTOR '+motor.target.toUpperCase():'';
    const controls='[] body '+(player.replay?'V live':'J push')+' I off'+
      (wide?'   P/N pause/step   ':'')+drive;
    return {title,events,values,controls};
  }
  const controls=wheels && !wide?'[] body  '+(player.replay?'V live':'J push')+suspension:
    player.replay?'[] body  Arrows scrub  V live  I close':
    wide?'[ ] select body    J push    P pause    N step    I close    H help':
    '[] body  J push  P/N pause/step  I off';
  return {title,events,values:pos+vel+units+(wide?suspension:''),controls};
}

export function drawInspector(frame,room,player) {
  if(!player.inspect) return;
  const {cols,rows}=frame;
  const {title,events,values,controls}=inspectorRows(room.bay,player,cols);
  const y=rows-3;
  frame.fill(0,y,cols,1,' ',{bg:4});
  frame.fill(0,y+1,cols,2,' ',{bg:0});
  frame.put(0,y,' INSPECT ',{fg:0,bg:6});
  frame.put(10,y,title.slice(0,cols-events.length-12),{fg:11,bg:4});
  frame.put(cols-events.length-1,y,events,{fg:15,bg:4});
  frame.put(1,y+1,values.slice(0,cols-1),{fg:14,bg:0});
  frame.put(1,y+2,(player.notice||controls).slice(0,cols-1),{fg:player.notice?11:7,bg:0});
}
