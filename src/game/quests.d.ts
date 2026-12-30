export type QuestStatus='locked'|'available'|'active'|'complete';
export interface QuestDefinition {
  /** Every prerequisite must be complete before acceptance. */
  readonly requires?:readonly string[];
  /** Positive target counts keyed by event name. */
  readonly objectives:Readonly<Record<string,number>>;
}
export type QuestLog={
  readonly version:1;
  /** Accepted quests only, including completed ones. */
  readonly progress:Readonly<Record<string,Readonly<Record<string,number>>>>;
};
export interface QuestObjective {
  readonly event:string;
  readonly goal:number;
  readonly count:number;
}
export interface Quests {
  start():QuestLog;
  restore(value:unknown):QuestLog;
  status(log:QuestLog,id:string):QuestStatus;
  /** Throws unless currently available. */
  accept(log:QuestLog,id:string):QuestLog;
  /** Advance every active matching objective, capped at its target. */
  trigger(log:QuestLog,event:string,amount?:number):QuestLog;
  objectives(log:QuestLog,id:string):readonly QuestObjective[];
}
/** Validate prerequisite graphs and index shared events once per game. */
export function createQuests(definitions:Readonly<Record<string,QuestDefinition>>):Quests;
