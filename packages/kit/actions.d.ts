import type { Handler, Tree, ViewNode } from '@lowtolerance/taf';
import type { createCommands } from '@lowtolerance/taf/ui/commands';
import type { PaneSize } from './split.js';
import type { KitLocale } from './messages.js';

export interface ActionStripProps {
  /** Focus scope, also the prefix for /more and /<command id>. */
  id: string;
  commands: ReturnType<typeof createCommands>;
  /** Prefer these IDs when space runs short. Registry order always wins ties. */
  keep?: readonly string[];
  /** Open the full, currently authorized command list. */
  onMore(): void | Promise<void>;
  moreLabel?: string;
  disabled?: boolean;
  w?: number;
  x?: number;
  y?: number;
}
export function ActionStrip(props: ActionStripProps): ViewNode;

export interface RailPaneProps extends PaneSize {
  id: string;
  open: boolean;
  /** Preferred trailing width, excluding the one-cell divider. */
  size: number;
  minMain: number;
  minRail: number;
  minHeight?: number;
  onResize: Handler<number>;
  focused?: string;
  accessibleLabel?: string;
  locale?: KitLocale;
  children: readonly [
    (bounds: PaneSize & {paired:boolean}) => Tree,
    (bounds: PaneSize) => Tree,
  ];
}
export function RailPane(props: RailPaneProps): ViewNode;
