import type {PhysicsWorld} from './index.js';

export type PhysicsTimelineModel = {
  readonly world: Pick<PhysicsWorld,'dimensions' | 'tick' | 'tickRate' | 'free'>;
};

export interface PhysicsCommandId {
  /** Positive, server-assigned player ID. */
  readonly player: number;
  /** Positive per-player command identity, never reused during a round. */
  readonly sequence: number;
}

export interface PhysicsCommand<Input = unknown> extends PhysicsCommandId {
  /** Positive solver tick on which to apply this command, starting at 1. */
  readonly tick: number;
  /** JSON data, copied and deeply frozen on acceptance. */
  readonly input: Input;
}

export interface PhysicsTimelineSave<Input = unknown> {
  readonly version: 1;
  readonly id: string;
  readonly dimensions: 2 | 3;
  readonly tickRate: number;
  readonly tick: number;
  readonly commands: readonly PhysicsCommand<Input>[];
  readonly rejected: readonly PhysicsCommandId[];
}

export interface PhysicsTimelineOptions<Model extends PhysicsTimelineModel, Input = unknown> {
  /** Version the recipe, initial conditions and random seed together. */
  id: string;
  /** Build a fresh, independent tick-zero model synchronously. */
  create(): Model;
  /** Process the ordered inputs and advance the world exactly once. May run during replay. */
  step(model: Model, commands: readonly PhysicsCommand<Input>[]): void;
  /** Check input against the game's command schema, including when resuming. */
  validate?(input: Input): boolean;
  /** Release the model and its world. Defaults to model.world.free(). */
  dispose?(model: Model): void;
  /** Round length and maximum rebuild cost, 1 to 3600, default 1200. */
  maxTicks?: number;
  /** Limits all confirmed, predicted and rejected IDs together, 1 to 4096, default 1024. */
  maxCommands?: number;
  /** Rebuild a saved round with this recipe before returning. */
  saved?: PhysicsTimelineSave<Input>;
}

export interface PhysicsTimeline<Model extends PhysicsTimelineModel, Input = unknown> {
  /** Re-read after a correction. A rollback retires the previous model and its handles. */
  readonly model: Model;
  readonly tick: number;
  readonly pending: number;
  readonly rollbacks: number;
  readonly preparing: boolean;
  /** Start an isolated correction of one pending prediction without changing the visible model. */
  prepare(command: PhysicsCommand<Input>): boolean;
  /** Replay up to 1–3600 ticks. True when ready for immediate confirm with the same command. */
  catchUp(budget: number): boolean;
  /** Release a prepared model, leaving the prediction pending. */
  cancelPreparation(): boolean;
  /** Stage one speculative command for a future tick. False on invalid or duplicate input. */
  predict(command: PhysicsCommand<Input>): boolean;
  /** Settle one command. Late changes replay synchronously unless a matching correction is ready. */
  confirm(command: PhysicsCommand<Input>): boolean;
  /** Withdraw a pending prediction. Returns false for an unknown or already settled ID. */
  reject(player: number, sequence: number): boolean;
  /** Returns false at the end of this bounded round. */
  advance(): boolean;
  /** Detached authoritative log and current clock. Unconfirmed inputs are omitted. */
  save(): PhysicsTimelineSave<Input>;
  free(): void;
}

export function createPhysicsTimeline<Model extends PhysicsTimelineModel, Input = unknown>(
  options: PhysicsTimelineOptions<Model,Input>
): PhysicsTimeline<Model,Input>;
