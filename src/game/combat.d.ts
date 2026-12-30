export interface CombatTarget {
  readonly hp:number;
  readonly armor?:number;
}
export interface DamageResult {
  readonly hp:number;
  /** Raw damage absorbed by armor. */
  readonly blocked:number;
  /** Actual health lost, excluding overkill. */
  readonly dealt:number;
  readonly defeated:boolean;
}
/** All arguments are nonnegative safe integers. Pierce bypasses flat armor. */
export function applyDamage(target:CombatTarget,amount:number,pierce?:number):DamageResult;

export interface Hitbox {
  readonly x:number;
  readonly y:number;
  readonly w:number;
  readonly h:number;
}
/** Axis-aligned, top-left origins. Shared edges alone do not overlap. */
export function hitboxesOverlap(a:Hitbox,b:Hitbox):boolean;

export interface Projectile extends Hitbox {
  readonly vx:number;
  readonly vy:number;
  /** Remaining simulation ticks, including the next movement. */
  readonly ttl:number;
}
export interface ProjectileStep<ID extends string|number=string|number> {
  /** Null on impact or expiry. */
  readonly projectile:Projectile|null;
  readonly hit:ID|null;
  /** Top-left position and fraction of the tick travelled. */
  readonly x:number;
  readonly y:number;
  readonly time:number;
}
/** Sweep against stationary targets. Closest entry wins, then lowest ID. */
export function stepProjectile<ID extends string|number>(
  projectile:Projectile,targets:readonly (Hitbox & {readonly id:ID})[]
):ProjectileStep<ID>;
