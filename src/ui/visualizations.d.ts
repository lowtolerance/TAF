import type {ViewNode,GeometryProps} from './node.js';
type PlotBounds = Pick<GeometryProps,'x'|'y'|'w'|'h'|'grow'|'hidden'|'minW'|'minH'|'maxW'|'maxH'|'priority'|'shrink'|'center'|'zIndex'>;
interface Plot extends PlotBounds {
  accessibleLabel?:string;
  bg?:number;
}
export type PlotValues = readonly number[] | Float32Array | Float64Array;
export interface ChartSeries {
  name?:string;
  color?:number;
  values:readonly (number|null|undefined)[] | Float32Array | Float64Array;
}
export interface ChartProps extends Plot {
  type?:'column'|'bar'|'line';
  title?:string;
  labels?:readonly string[];
  /** Use data for a single series or series for up to eight. Null means a gap. */
  data?:ChartSeries['values'];
  series?:readonly ChartSeries[];
}
export function Chart(props:ChartProps):ViewNode;
export interface SparklineProps extends Plot {
  values:PlotValues;
  fg?:number;
}
export function Sparkline(props:SparklineProps):ViewNode;
export interface MeterProps extends Plot {
  value:number;
  min?:number;
  max?:number;
  fg?:number;
  /** Switch to warningFg at or above this value, in the same units as value. */
  warning?:number;
  warningFg?:number;
}
export function Meter(props:MeterProps):ViewNode;
export interface WaveformProps extends Plot {
  /** Normalized samples. Display clips at -1 and +1. */
  samples:PlotValues;
  fg?:number;
}
export function Waveform(props:WaveformProps):ViewNode;
