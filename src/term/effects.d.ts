export interface EffectSpec {
  kind:'burst'|'ring';
  x:number;
  y:number;
  radius?:number;
  ms?:number;
}
export interface EffectPacket extends Required<EffectSpec> {
  t:'fx';
  v:1;
  cols:number;
  rows:number;
}
export interface EffectCell {x:number;y:number;ch:string}
export function effectPacket(spec:EffectSpec,cols:number,rows:number):Readonly<EffectPacket>;
export function effectCells(packet:EffectPacket,elapsed:number):EffectCell[];
export function effectPlayer(options:{
  size():{cols:number;rows:number};
  paint(cells:EffectCell[]):void;
  reduced?():boolean;
  clock?:{
    requestAnimationFrame(fn:(now:number)=>void):number;
    cancelAnimationFrame(id:number):void;
  };
}):{receive(text:string):boolean;clear():void};
