export interface UndoHistory<T> {
  /** A fresh JSON copy. Changes take effect only after commit. */
  readonly value: T;
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  readonly bytes: number;
  /** Coalesce adjacent edits with an equal group. Returns false for a no-op. */
  commit(next: T, options?: {group?: string}): boolean;
  endGroup(): void;
  /** At a boundary, returns the current value unchanged. */
  undo(): T;
  redo(): T;
  /** Replace the document and discard both stacks. */
  reset(next: T): void;
}
/** Caller-local JSON state. Defaults to 100 undo steps and 1 MiB including the current snapshot. */
export function createUndoHistory<T>(initial: T, options?: {limit?: number; maxBytes?: number}): UndoHistory<T>;
