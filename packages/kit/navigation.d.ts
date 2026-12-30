import type { KitLocale } from './messages.js';
import type {Handler, KeyEvent, ListProps, ViewNode} from '@lowtolerance/taf';
import type {createCommands} from '@lowtolerance/taf/ui/commands';

type Position = Pick<ListProps, 'w' | 'x' | 'y' | 'accessibleLabel' | 'theme' | 'fg' | 'bg' | 'at'> & {
  id: string;
  locale?: KitLocale;
};
export interface MenuGroup {
  label: string;
  commands: ReturnType<typeof createCommands>;
}
export type MenuShortcut = `f${1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12}`;
export interface MenuBarController {
  readonly open: boolean;
  /** Call for unhandled keys. Returns true when the shortcut was consumed. */
  onKey(event: KeyEvent): boolean;
  render(props: Position): ViewNode;
}
export function createMenuBar(groups: readonly MenuGroup[], options?: {shortcut?: MenuShortcut}): MenuBarController;
export type MenuBarProps = Position & {bar: MenuBarController};
export function MenuBar(props: MenuBarProps): ViewNode;

export {createTreeView, TreeView, type TreeNode, type TreeViewController, type TreeViewProps} from '@lowtolerance/taf';
