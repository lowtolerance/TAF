export type ResourceAmounts=Readonly<Record<string,number>>;
export interface AbilityState {
  readonly version:1;
  readonly maximum:ResourceAmounts;
  readonly resources:ResourceAmounts;
  /** Remaining ticks by ability ID. Ready abilities have no entry. */
  readonly cooldowns:ResourceAmounts;
}
export interface AbilityEffect {
  readonly kind:string;
  readonly [field:string]:unknown;
}
export interface AbilityDefinition<Effect extends AbilityEffect=AbilityEffect> {
  readonly id:string;
  readonly cost?:ResourceAmounts;
  readonly cooldown?:number;
  /** Detached data for the host to apply, in order, only on success. */
  readonly effects:readonly Effect[];
}
export interface AbilityCheck {
  readonly ready:boolean;
  readonly cooldown:number;
  /** Only the resources in deficit, with the required additional amount. */
  readonly missing:ResourceAmounts;
}
export interface AbilityUse<Effect extends AbilityEffect=AbilityEffect> {
  readonly state:AbilityState;
  readonly effects:readonly Readonly<Effect>[];
}
/** Resources start full unless overridden in initial. */
export function createAbilities(maximum:ResourceAmounts,initial?:ResourceAmounts):AbilityState;
export function checkAbility(state:AbilityState,definition:AbilityDefinition):AbilityCheck;
/** Null if unavailable. Use host-defined costs and effects. */
export function useAbility<Effect extends AbilityEffect>(
  state:AbilityState,definition:AbilityDefinition<Effect>
):AbilityUse<Effect>|null;
/** Replenish by these amounts per tick, capped at the resource maximum. */
export function advanceAbilities(state:AbilityState,regen?:ResourceAmounts,ticks?:number):AbilityState;
