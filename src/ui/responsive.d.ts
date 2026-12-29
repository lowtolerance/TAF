export interface SizeQuery {
  minCols?:number;
  maxCols?:number;
  minRows?:number;
  maxRows?:number;
}
export type Breakpoints = Readonly<Record<string,SizeQuery & {
  readonly client?:Readonly<Partial<Record<'pointer'|'drag'|'plain'|'reducedMotion'|'keyPhases'|'constrained',boolean>> & {color?:16|256|'truecolor'}>;
}>>;
export interface ContainerSize {
  readonly cols:number;
  readonly rows:number;
  readonly active:readonly string[];
}
export const defaultBreakpoints:Readonly<Record<'compact'|'standard'|'wide',SizeQuery>>;
export function matchesSize(size:{cols:number;rows:number}, query:SizeQuery):boolean;
