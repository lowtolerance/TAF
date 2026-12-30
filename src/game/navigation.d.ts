export type NavPoint = {x:number; y:number};
export type NavPoint3 = NavPoint & {z:number};
export interface NavOptions {
  /** Positive maximum number of settled cells or faces, including the origin. */
  maxVisited?: number;
}
export type NavPath<Point> = {
  visited: number;
  /** Inclusive endpoints on success. Empty on failure. */
  points: Point[];
} & ({status:'found'; cost:number} | {status:'unreachable'|'budget'; cost:null});

export interface NavFlow {
  readonly visited: number;
  readonly complete: boolean;
  /** Rebuild after edits. Reading a stale field throws. */
  readonly stale: boolean;
  /** Null at the goal and in cells that were not settled. */
  next(from: NavPoint): NavPoint | null;
  /** Infinity for cells that were not settled. */
  distance(from: NavPoint): number;
}

export interface NavGrid {
  readonly width: number;
  readonly height: number;
  readonly revision: number;
  cost(x: number,y: number): number;
  /** Zero blocks entry. Costs 1–65,535 weight movement into a cell. */
  setCost(x: number,y: number,cost: number): void;
  path(from: NavPoint,to: NavPoint,options?: NavOptions): NavPath<NavPoint>;
  flow(to: NavPoint,options?: NavOptions): NavFlow;
}

export function createNavGrid(options: {
  width: number;
  height: number;
  /** Read once per cell in row order. Defaults to 1. */
  cost?: (x: number,y: number)=>number;
  /** Off by default. Diagonals require both adjacent sides open. */
  diagonal?: boolean;
}): NavGrid;

export interface NavMesh {
  readonly revision: number;
  /** Lowest-index open face containing the point, or null off the mesh. */
  locate(point: NavPoint3): number | null;
  setBlocked(index: number,blocked: boolean): void;
  path(from: NavPoint3,to: NavPoint3,options?: NavOptions): NavPath<NavPoint3> & {
    triangles: number[];
  };
}
export function createNavMesh(options: {
  vertices: readonly NavPoint3[];
  /** Each face uses exactly three vertex indices. Shared edges connect faces. */
  triangles: readonly (readonly number[])[];
}): NavMesh;
