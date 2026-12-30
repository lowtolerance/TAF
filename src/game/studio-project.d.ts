export type StudioRole = 'pilot'|'wing'|'warden';
export type StudioSpriteId = 'ship'|'kite'|'wisp';
export type StudioTile = '.'|'#'|'*'|'O';
export type StudioColor = '0'|'1'|'2'|'3'|'4'|'5'|'6'|'7'|'8'|'9'|'a'|'b'|'c'|'d'|'e'|'f';
export type StudioAction = 'near'|'seek'|'patrol'|'idle';

export interface StudioEntity {
  readonly id:StudioRole;
  /** Zero-based tile coordinates of the spawn. */
  readonly x:number;
  readonly y:number;
  readonly sprite:StudioSpriteId;
  readonly shape:'box'|'circle';
  /** Circle radius or box half extent in tiles, 0.15–0.45. */
  readonly radius:number;
  /** Tiles per second, 1–6. */
  readonly speed:number;
}

export interface StudioClip {
  /** Ticks per frame, 1–12. */
  readonly period:number;
  /** One to six 10 × 8 frames, with a dot for transparency. */
  readonly frames:readonly (readonly string[])[];
}

/** An immutable, detached, versioned Studio scene. */
export interface Project {
  readonly version:1;
  readonly name:string;
  /** Nine rows of sixteen tiles, exactly one gate. */
  readonly tiles:readonly string[];
  /** Pilot, wing and warden in order. */
  readonly entities:readonly StudioEntity[];
  readonly sprites:Readonly<Record<StudioSpriteId,StudioClip>>;
  readonly behavior:{
    readonly root:'selector'|'sequence';
    readonly nodes:readonly StudioAction[];
    readonly range:number;
  };
  readonly particles:{readonly count:number; readonly life:number; readonly color:StudioColor};
  readonly mix:Readonly<Record<'master'|'engine'|'pickup'|'impact',number>>;
  readonly network:{readonly enabled:boolean; readonly lag:number; readonly loss:number};
}

type Mutable<T> = T extends object ? {-readonly [K in keyof T]:Mutable<T[K]>} : T;
export type ProjectDraft = Mutable<Project>;

export interface Editor {
  readonly project:Project;
  /** Starts at zero and increases on edits, loads, undo and redo. */
  readonly revision:number;
  readonly canUndo:boolean;
  readonly canRedo:boolean;
  /** Edit a mutable draft synchronously. Invalid edits throw. Unchanged data returns false. */
  edit(fn:(draft:ProjectDraft)=>void):boolean;
  /** Accept JSON text or project data. A stale expected revision throws before import. */
  load(input:unknown,expectedRevision?:number):boolean;
  /** Moving the gate clears its previous cell in the same transaction. */
  paint(x:number,y:number,tile:StudioTile):boolean;
  pixel(sprite:StudioSpriteId,frame:number,x:number,y:number,ink:StudioColor|'.'):boolean;
  undo():boolean;
  redo():boolean;
}

export function starterProject():Project;
export function readProject(input:unknown):Project;
export function writeProject(project:Project):string;
/** One independent session, up to 64 undo steps. */
export function createEditor(initial?:Project):Editor;
