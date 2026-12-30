export interface SkillDefinition {
  readonly max:number;
  /** Point cost for each rank. Defaults to one. */
  readonly cost?:number;
  /** Minimum level. Defaults to one. */
  readonly level?:number;
  /** All named skills must meet these minimum ranks. */
  readonly requires?:Readonly<Record<string,number>>;
}
export interface ProgressionOptions {
  /** Strictly increasing cumulative XP totals for level two onward. */
  readonly thresholds:readonly number[];
  readonly skills?:Readonly<Record<string,SkillDefinition>>;
  readonly pointsPerLevel?:number;
}
export interface Progression extends Required<ProgressionOptions> {
  readonly version:1;
  readonly level:number;
  readonly xp:number;
  readonly points:number;
  /** Only learned skills are present. */
  readonly ranks:Readonly<Record<string,number>>;
}
export function createProgression(options:ProgressionOptions):Progression;
export function restoreProgression(value:unknown):Progression;
/** Award a nonnegative integer. Crossing several thresholds grants points for each. */
export function gainExperience(state:Progression,amount:number):Progression;
/** Null at the final level. */
export function experienceToNext(state:Progression):number|null;
export function canLearn(state:Progression,key:string):boolean;
export function learnSkill(state:Progression,key:string):Progression|null;
