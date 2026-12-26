import type { KitLocale } from './messages.js';
import type { Handler, Tree, ViewNode } from '@lowtolerance/taf';

export interface PaneSize { w: number; h: number }
export type Pane = Tree | ((bounds: PaneSize) => Tree);
export interface SplitPaneProps extends PaneSize {
  /** Stable focus target for the divider. */
  id: string;
  axis?: 'columns' | 'rows';
  /** Preferred extent of the first pane in cells. */
  size: number;
  minFirst?: number;
  minSecond?: number;
  onResize: Handler<number>;
  children: readonly [Pane, Pane];
  accessibleLabel?: string;
  locale?: KitLocale;
  /** Pass the view's focused id to highlight the divider. */
  focused?: string;
  disabled?: boolean;
  x?: number;
  y?: number;
}
export function SplitPane(props: SplitPaneProps): ViewNode;
