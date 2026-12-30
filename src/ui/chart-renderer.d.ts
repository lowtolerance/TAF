import type {Screen} from '../term/screen.js';
export const chartTypes:readonly ['column','bar','line'];
export const maxSeries:8;
export function ticks(min:number,max:number,count:number):number[];
export function short(value:number):string;
export function sparkline(values:readonly (number|undefined)[],encoding?:'utf8'|'cp437'):string;
export function drawChart(spec:{type:typeof chartTypes[number]; title:string; labels:string[];
  series:{name:string;values:(number|undefined)[]}[]},cols:number,rows:number,
  colors:{paper:number;head:number;soft:number;dim:number;rule:number;axis:number;series:number[]},
  encoding?:'utf8'|'cp437'):Screen;
