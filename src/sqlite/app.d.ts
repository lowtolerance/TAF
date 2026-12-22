import type { KeyInput, ViewHost } from '../ui/view.js';

export interface SQLiteServices {
  /** A trusted local file. Omit for the in-memory music catalog. */
  database?: string;
  title?: string;
  download?(filename: string, csv: string): void | Promise<void>;
}

export interface SQLiteHost extends Omit<ViewHost, 'key'> {
  readonly signal: AbortSignal;
  readonly services: Readonly<SQLiteServices>;
  key(ms?: number): Promise<KeyInput | null>;
}

export default function sqlite(ui: SQLiteHost): Promise<void>;
