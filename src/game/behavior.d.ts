/** JSON data for a single agent. Ticks count completed updates in the current state. */
export type MachineState = {state: string; ticks: number};
export type StateTransition<C> = {
  readonly to: string;
  readonly when: (context: C, ticks: number, state: string)=>boolean;
};
export interface StateMachine<C> {
  start(): MachineState;
  step(previous: MachineState, context: C): MachineState;
}
/** First matching global rule, then first matching local rule. No chained transitions. */
export function createStateMachine<C=unknown>(options: {
  readonly initial: string;
  readonly states: Readonly<Record<string, readonly StateTransition<C>[]>>;
  readonly any?: readonly StateTransition<C>[];
}): StateMachine<C>;

/** Highest finite score wins. Null disables that option. Equal scores retain declaration order. */
export function createUtilitySelector<C=unknown>(options: readonly {
  readonly id: string;
  readonly score: (context: C)=>number | null;
}[]): (context: C)=>string | null;

export type BehaviorResult = 'success' | 'failure' | 'running';
export type BehaviorNode<C> =
  | {readonly action: (context: C, elapsed: number)=>BehaviorResult}
  | {readonly condition: (context: C)=>boolean}
  | {readonly selector: readonly BehaviorNode<C>[]; readonly reactive?: boolean}
  | {readonly sequence: readonly BehaviorNode<C>[]; readonly reactive?: boolean};
/** Active child indices from the root and elapsed ticks of the running action. */
export type BehaviorState = {status: 'ready' | BehaviorResult; path: number[]; ticks: number};
export interface BehaviorTree<C> {
  start(): BehaviorState;
  step(previous: BehaviorState, context: C): BehaviorState;
}
/** Selectors retry higher priorities by default. Sequences resume their active child. */
export function createBehaviorTree<C=unknown>(definition: BehaviorNode<C>): BehaviorTree<C>;
