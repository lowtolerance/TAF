import type {Project,StudioColor,StudioRole} from './studio-project.js';

export interface SimInput {
  /** Normalized direction. Diagonal thrust is capped at the configured speed. */
  readonly x?:number;
  readonly y?:number;
  /** Omit both to send a follow command to the wing. Send zero to stop. */
  readonly wingX?:number;
  readonly wingY?:number;
}

export interface SimPoint {
  /** Tile centers are integers. Positive Y points down. */
  readonly x:number;
  readonly y:number;
}

export interface SimBody extends SimPoint {
  readonly id:StudioRole;
  /** Resolved displacement in tiles per second. */
  readonly vx:number;
  readonly vy:number;
  /** Zero-based index into the entity's current sprite clip. */
  readonly frame:number;
}

export interface SimParticle extends SimPoint {
  readonly vx:number;
  readonly vy:number;
  readonly life:number;
  readonly color:StudioColor;
}

export interface SimSound {
  readonly bus:'engine'|'pickup'|'impact';
  /** Linear level after the master, source bus and distance attenuation. */
  readonly gain:number;
  readonly pan:number;
  readonly caption:string;
}

export interface SimFrame {
  readonly tick:number;
  /** Pilot, optional wing, warden. */
  readonly bodies:readonly SimBody[];
  readonly tiles:readonly string[];
  readonly score:number;
  readonly won:boolean;
  /** Remaining ticks of protection after a warden contact. */
  readonly grace:number;
  readonly particles:readonly SimParticle[];
  readonly sounds:readonly SimSound[];
  readonly contacts:readonly string[];
  /** Tile-center clearance path through the warden's mesh corridor. */
  readonly path:readonly SimPoint[];
  readonly mesh:readonly SimPoint[];
  readonly triangles:readonly (readonly [SimPoint,SimPoint,SimPoint])[];
  /** Zero-based child index. -1 means no action is running. */
  readonly activeNode:number;
  readonly intent:'seek'|'patrol'|'idle';
  readonly network:{
    readonly sent:number;
    readonly dropped:number;
    readonly queued:number;
    readonly delivered:number;
  };
}

export interface Simulation {
  readonly project:Project;
  readonly frame:SimFrame;
  readonly historyLength:number;
  readonly canRewind:boolean;
  readonly canReplay:boolean;
  /** Advance one tick at 12 Hz. A finished scene holds the winning frame. */
  step(input?:SimInput):SimFrame;
  /** Atomic. Returns false when the requested number of ticks is unavailable. */
  rewind(steps?:number):boolean;
  /** Re-simulate the next recorded input. Stepping manually starts a new branch. */
  replay():boolean;
  reset():void;
  /** Validate before committing. A changed project starts a new debug history. */
  reload(project:Project):void;
}

export function createSimulation(project:Project):Simulation;
