export type FactionStance='allied'|'neutral'|'hostile';
export type FactionState={
  readonly version:1;
  /** The player's reputation with each faction. */
  readonly scores:Readonly<Record<string,number>>;
  /** Non-neutral treaties, sorted ID pairs separated by a vertical bar. */
  readonly relations:Readonly<Record<string,'allied'|'hostile'>>;
};
export interface Factions {
  start():FactionState;
  restore(value:unknown):FactionState;
  score(state:FactionState,id:string):number;
  stance(state:FactionState,id:string):FactionStance;
  /** Add a signed integer and clamp to the interval [-100,100]. */
  adjust(state:FactionState,id:string,delta:number):FactionState;
  relation(state:FactionState,a:string,b:string):FactionStance;
  /** Change both directions at once. A faction is always its own ally. */
  relate(state:FactionState,a:string,b:string,stance:FactionStance):FactionState;
}
/** Between 1 and 64 unique IDs. Inclusive reputation thresholds default to +25 and -25. */
export function createFactions(ids:readonly string[],options?:{
  alliedAt?:number; hostileAt?:number;
}):Factions;
