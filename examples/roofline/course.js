import {createAnimator,createTileController,createWorld} from '@lowtolerance/taf/game';

// Each span is [first tile, first empty tile, top row].
export const roofs=[[0,8,8],[10,19,7],[22,30,8],[32,42,7],[45,54,7]];
export const goal=50*16;
const tile=(x,y)=>x<0 || roofs.some(([a,b,top])=>a<=x && x<b && y>=top) ? '#' : '';

// The two legs alternate. Knees flex toward the back, elbows toward the front.
// Both the glyph sequence and the articulated pose come from this timeline.
function stride(ticks,reach,lean) {
  return {frames:[1,-1].map(side=>({
    ticks,sprite:side===1?'reach':'push',event:'step',
    pose:{spine:-1.57+lean,upper:1.25-side*reach,farUpper:1.25+side*reach,
      knee:.65+side*.35,farKnee:.65-side*.35,
      arm:3.2+side*reach,farArm:3.2-side*reach},
  }))};
}
const still=(sprite,pose,event)=>({loop:false,frames:[{ticks:12,sprite,pose,event}]});
const animator=createAnimator({
  initial:'idle',fadeTicks:3,
  rest:{spine:-1.56,arm:3.42,elbow:-.95,farArm:2.9,farElbow:-1.15,
    upper:1.1,knee:.5,farUpper:1.65,farKnee:.38},
  clips:{
    idle:{frames:[{ticks:22,sprite:'stand'},{ticks:22,sprite:'stand',pose:{spine:-1.44,arm:3.55}}]},
    walk:stride(8,.38,.12),run:stride(5,.87,.35),
    jump:still('lift',{spine:-1.25,upper:-.15,knee:1.62,farUpper:1.85,farKnee:.8,
      arm:3.85,farArm:1.8},'launch'),
    fall:still('drop',{upper:.75,knee:.65,farUpper:1.35,farKnee:1.05,arm:4.45,farArm:1.42}),
    land:still('brace',{spine:-.78,arm:3.2,farArm:2.2},'impact'),
    dash:still('bolt',{spine:-.58,arm:3.5,elbow:-.25,farArm:.38,farElbow:-.15,
      upper:2.48,knee:.37,farUpper:1.15,farKnee:1.32},'burst'),
  },
});

// The demo feeds the same buttons as a player. No position or pose overrides.
function pilot(s) {
  const edge=roofs.find(([,b])=>s.x<b*16)?.[1];
  const jump=s.grounded ? s.x+25>=edge*16 : s.jumpHeld && s.vy<0;
  return {right:true,jump,dash:s.x>=306 && s.x<310 || s.x>=672 && s.x<676};
}

export function createCourse() {
  const controller=createTileController({tile,x:22,y:102,width:10,height:26,
    tuning:{speed:1.7,jumpSpeed:5.6,gravity:.32,dashSpeed:5.5,dashTicks:7},
    sprintSpeed:2.7,abilities:{dash:true,doubleJump:true}});
  const world=createWorld();
  const actor=world.spawn({motor:controller.snapshot(),animation:animator.start(),stride:0,steps:0,cue:null});
  const get=name=>world.get(actor,name);
  const result=()=>{
    const s=get('motor');
    return s.y>160 ? 'missed' : s.x>=goal && s.grounded ? 'delivered' : null;
  };
  world.system('move',(w,input)=>{
    const saved=get('motor');
    controller.restore(saved);
    const buttons=input.demo ? pilot(saved) : input;
    const direction=Number(!!buttons.right)-Number(!!buttons.left);
    const stride=direction ? (direction===saved.facing ? get('stride')+1 : 1) : 0;
    w.set(actor,'stride',stride);
    const s=controller.step({...buttons,sprint:stride>12});
    const frame=animator.step(get('animation'),{clip:s.motion,restart:controller.events.includes('doubleJump')});
    w.set(actor,'motor',s);
    w.set(actor,'animation',frame.state);
    for (const cue of frame.events) {
      w.set(actor,'cue',cue);
      if (cue.name==='step') w.set(actor,'steps',get('steps')+1);
    }
  });
  return {world,actor,result,
    step(input={}) { if (!result()) world.step(input); },
    frame() { return {s:get('motor'),...animator.sample(get('animation')),cue:get('cue'),steps:get('steps')}; },
  };
}
