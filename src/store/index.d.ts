import type { Screen } from '../term/screen.js';
export type StoreSchema = Readonly<Record<string, 'value' | 'map' | { list: number }>>;
export type StoreRow = Readonly<Record<string, unknown>>;
export interface StoreReader {
  has(field: string): boolean;
  /** A value, a list's rows, or a map's rows sorted by id. */
  get(field: string): any;
  row(field: string, id: string): StoreRow | undefined;
  size(field: string): number;
}
export interface StoreChange {
  set(field: string, value: unknown): void;
  append(field: string, ...rows: unknown[]): void;
  put(field: string, id: string, row: object): void;
  patch(field: string, id: string, part: object): void;
  remove(field: string, id: string): void;
}
/** Each change method is one commit and returns its sequence number. */
export interface StoreScope extends StoreReader {
  readonly name: string;
  readonly seq: number;
  set(field: string, value: unknown): number;
  append(field: string, ...rows: unknown[]): number;
  put(field: string, id: string, row: object): number;
  patch(field: string, id: string, part: object): number;
  remove(field: string, id: string): number;
  commit(change: (tx: StoreChange) => void): number;
  close(): void;
}
export interface StoreLink {
  subscribe(name: string, resume?: { epoch: string; seq: number; number?: number }): boolean;
  unsubscribe(name: string): void;
  show(view: string, bind: Readonly<Record<string, string>>): void;
  recheck(): void;
  drain(): void;
  receive(text: string): boolean;
  close(): void;
  readonly blocked: boolean;
}
export interface StoreHost {
  readonly epoch: string;
  readonly counters: Readonly<Record<'commits' | 'encoded' | 'writes' | 'bytes' | 'catchups' | 'snapshots' | 'connections', number>>;
  scope(name: string, schema: StoreSchema, initial?: object): StoreScope;
  /** Install a view and return the name clients know it by. */
  view(definition: StoreView): string;
  /** write returns false when the transport is full. Call drain() when it has room. */
  connect(options: { write(text: string): boolean | void; allow?(scope: string): boolean }): StoreLink;
  close(): void;
}
export function createStoreHost(options?: { epoch?: string; log?: number; verifyEvery?: number }): StoreHost;

export interface StoreReplica {
  receive(text: string): boolean;
  get(scope: string): StoreReader | undefined;
  stale(scope: string): boolean;
  seq(scope: string): number | undefined;
  resume(): string[];
  readonly view: { value: StoreView; read(alias: string): StoreReader | undefined } | undefined;
  readonly counters: Readonly<{ frames: number; snapshots: number; resyncs: number }>;
}
/** onChange receives a scope name, or null when the view changed. */
export function createStoreReplica(options?: {
  send?(text: string): void; onChange?(scope: string | null): void; views?: Map<string, StoreView>;
}): StoreReplica;

export type StoreColor = string | { by: string; of: readonly string[] };
export interface StoreSpan { t: string; w?: number; right?: boolean; fg?: StoreColor; at?: string; when?: string }
interface StoreNode { size?: number; wide?: number; fg?: StoreColor; bg?: StoreColor }
export type StoreView = StoreNode & (
  | { k: 'col' | 'row'; in: readonly StoreView[]; gap?: number }
  | { k: 'text'; t: string; at?: string } | { k: 'text'; spans: readonly StoreSpan[] }
  | { k: 'line' | 'rule' }
  | { k: 'list'; of: string; item: readonly StoreSpan[]; follow?: boolean }
  | { k: 'field'; of: string; cursor?: string; prompt?: string });
export function checkView(definition: StoreView): StoreView;
export function viewHash(view: StoreView): string;
/** zone is the reader's offset from UTC in minutes, for {at|time}. */
export function drawStoreView(screen: Screen, view: StoreView, read: (alias: string) => StoreReader | undefined, options?: { zone?: number }): void;
/** One or more APC strings, safe to write to a client that negotiated the store. */
export function frameStore(text: string): string;
export function storeFrames(receive: (text: string) => void): (sequence: string) => boolean;
