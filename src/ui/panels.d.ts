import type { BoxProps, Tree } from './node.js';

export interface PanelAction {
  readonly id: string;
  readonly label: string;
  readonly key: string;
}
export interface PanelSpec {
  readonly id: string;
  readonly label: string;
  readonly collapsed?: boolean;
  readonly lines?: readonly string[];
  readonly actions?: readonly PanelAction[];
}
export interface PanelSnapshot extends Required<PanelSpec> {
  readonly role: 'region';
  readonly focused: boolean;
}
export interface PanelGroup {
  readonly focused: string;
  setVisible(id: string, show: boolean): void;
  focus(id: string): void;
  next(): void;
  toggle(id: string): void;
  update(id: string, patch: Partial<Omit<PanelSpec,'id'>>): void;
  snapshot(): PanelSnapshot[];
  command(key: string): string | undefined;
  plain(options?: {changesOnly?: boolean}): string;
}
export function createPanels(specs: readonly PanelSpec[]): PanelGroup;
/** Style the box without replacing the snapshot's identity, heading or content. */
export function panelTree(panel: PanelSnapshot, bounds?: Pick<BoxProps,
  'x' | 'y' | 'w' | 'h' | 'grow' | 'center' | 'padding' |
  'kind' | 'fg' | 'bg' | 'at' | 'titleStyle' | 'theme'
>): Tree;
