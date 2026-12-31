import {presentationTiers} from './progressive.js';

// Return equal-sized panes for a single simulation snapshot. Each pane has
// a heading at y-1. Only inline pixel transports can share a grid with text.
export function tierGrid(caps,{x=0,y=0,w,h,minWidth=1,minHeight=1}) {
  if (![x,y,w,h,minWidth,minHeight].every(Number.isSafeInteger) ||
      x<0 || y<0 || w<0 || h<0 || minWidth<1 || minHeight<1 ||
      !Number.isSafeInteger(x+w) || !Number.isSafeInteger(y+h))
    throw RangeError('Invalid comparison grid');
  const tiers=presentationTiers(caps,caps?.graphicsMode==='web'?'web':'text');
  const width=Math.floor(w/2), height=Math.floor(h/(tiers.length>2 ? 2 : 1));
  if (tiers.length<2 || width<minWidth || height-1<minHeight) return [];
  return tiers.map((tier,i)=>({
    tier, x:x+(i%2 ? w-width : 0), y:y+1+(i>1 ? h-height : 0), w:width, h:height-1,
  }));
}
