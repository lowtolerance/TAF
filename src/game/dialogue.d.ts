export type DialogueFact=string|number|boolean;
export type DialogueFacts=Readonly<Record<string,DialogueFact>>;
export type DialogueCondition=DialogueFact|
  {readonly min:number;readonly max?:number}|{readonly min?:number;readonly max:number};
export interface DialogueOption {
  readonly id:string;
  readonly text:string;
}
export interface DialogueChoice extends DialogueOption {
  readonly to:string;
  /** All named facts must match. Numeric bounds are inclusive. */
  readonly when?:Readonly<Record<string,DialogueCondition>>;
}
export interface DialogueNode {
  readonly speaker?:string;
  readonly text:string;
  readonly choices?:readonly DialogueChoice[];
}
export interface DialogueView {
  readonly speaker?:string;
  readonly text:string;
  readonly choices:readonly DialogueOption[];
  /** True only for a terminal node, not temporarily hidden choices. */
  readonly end:boolean;
}
export type DialogueState={
  readonly version:1;
  readonly node:string;
  readonly turn:number;
};
export interface Dialogue {
  start(node:string):DialogueState;
  restore(value:unknown):DialogueState;
  view(state:DialogueState,facts?:DialogueFacts):DialogueView;
  /** Recheck facts and follow exactly one edge. Throws for hidden or unknown options. */
  choose(state:DialogueState,id:string,facts?:DialogueFacts):DialogueState;
}
/** Branching text with serializable progress and no embedded scripts. */
export function createDialogue(nodes:Readonly<Record<string,DialogueNode>>):Dialogue;
