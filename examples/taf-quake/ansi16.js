// Screen-space ordered thresholds, anchored to the terminal grid across frames.
const bayer=[0,8,2,10,12,4,14,6,3,11,1,9,15,7,13,5];
const stone=[0,8,8,7,7,15], iron=[0,4,8,6,7,15], water=[0,4,6,12,14,15];
const earth=[0,8,3,7,11,15], fire=[0,1,3,9,11,15], blood=[0,1,1,9,9,15];
const moss=[0,2,2,10,11,15], violet=[0,5,5,13,13,15];
function ramp(r,g,b,y) {
  const d=Math.max(7,y*.17);
  if(g-r>d && g-b>d)return moss;
  if(b-g>d && r-g>d)return violet;
  if(b-r>d || (g-r>d && b>g-5))return water;
  if(r-g>d && r-g>1.65*(g-b)+5)return blood;
  if(r-b>Math.max(12,y*.68))return fire;
  if(r-b>Math.max(8,y*.24))return earth;
  return y<43 ? iron : stone;
}

// CP437 terminals that use bold for intensity have only eight backgrounds.
// Put the brighter half in the foreground and use a full block for a solid.
export function pair(screen,x,y,a,b,classic){
  if(classic && b>=8){
    if(a===b){screen.set(x,y,'█',a,0);return;}
    if(a<8){screen.set(x,y,'▄',b,a);return;}
    b=b===8?0:b===15?7:b===11?3:b-8;
  }
  screen.set(x,y,'▀',a,b);
}

export function ansiScene(){
  let cols,rows,luma,ramps,history,previous,priorRamp,exposure;
  return function paint(screen,{width,height,pixels},hud,classic,cw=8,ch=16,economy=false){
    const available=screen.rows-(hud && screen.rows>2?1:0);
    const scale=Math.min(screen.cols*cw/width,available*ch/height);
    const w=Math.min(width,Math.max(1,Math.round(width*scale/cw)));
    const h=Math.min(height+(height&1),2*Math.max(1,Math.round(height*scale/ch)));
    const left=(screen.cols-w)>>1,top=(available-(h>>1))>>1;
    if(w!==cols || h!==rows){
      cols=w;rows=h;
      luma=new Float32Array(w*h);
      previous=new Float32Array(w*h).fill(-100);
      ramps=new Array(w*h);priorRamp=new Array(w*h);
      history=new Uint8Array(w*h);
      exposure=undefined;
    }
    let sum=0;
    for(let y=0,i=0;y<h;y++){
      const start=Math.floor(y*height/h),end=Math.max(start+1,Math.floor((y+1)*height/h));
      for(let x=0;x<w;x++,i++){
        const a=Math.floor(x*width/w),b=Math.floor((x+1)*width/w);
        let red=0,green=0,blue=0;
        for(let j=start;j<end;j++)for(let k=a+j*width;k<b+j*width;k++){
          const px=pixels[k],r=px>>11,g=px>>5&63,v=px&31;
          red+=r*r;green+=g*g;blue+=v*v;
        }
        const n=(end-start)*(b-a);
        const r=Math.sqrt(red/n)*255/31,g=Math.sqrt(green/n)*255/63,v=Math.sqrt(blue/n)*255/31;
        const value=(r*3+g*6+v)/10;
        sum+=Math.min(140,value);
        luma[i]=value;
        ramps[i]=ramp(r,g,v,value);
      }
    }
    const target=Math.max(.82,Math.min(1.55,52/Math.max(1,sum/(w*h))));
    exposure=exposure===undefined?target:exposure+.08*(target-exposure);
    for(let y=0,i=0;y<h;y++)for(let x=0;x<w;x++,i++){
      const v=luma[i];
      const avg=((x?luma[i-1]:v)+(x+1<w?luma[i+1]:v)+(y?luma[i-w]:v)+(y+1<h?luma[i+w]:v))*.25;
      const edge=Math.max(-13,Math.min(15,(v-avg)*.34));
      const level=(v+edge)*exposure;
      const value=level+(bayer[(x&3)+4*(y&3)]-7.5)*.8;
      const step=value<21?0:value<44?1:value<73?2:value<108?3:value<157?4:5;
      const color=ramps[i][step];
      if(Math.abs(level-previous[i])>10 || (priorRamp[i]!==ramps[i] && color!==history[i])){
        previous[i]=level;priorRamp[i]=ramps[i];
        history[i]=color;
      }
    }
    screen.clear();screen.hideCursor();
    // On a slow link keep the reticle and the HUD at full resolution.
    // Repeated pairs cost one color change for the entire run.
    for(let y=0;y<h;y+=2)for(let x=0;x<w;){
      const run=economy && w>=48 && Math.abs(x-w/2)>w*.12 ? Math.min(2,w-x) : 1;
      const i=y*w+x;
      for(let k=0;k<run;k++)
        pair(screen,left+x+k,top+(y>>1),history[i],history[i+w],classic);
      x+=run;
    }
    if(typeof hud==="function" && available<screen.rows)hud(screen,available);
    else if(hud && available<screen.rows)screen.put(0,available,hud.slice(0,screen.cols-1),{fg:15,bg:0});
  };
}
