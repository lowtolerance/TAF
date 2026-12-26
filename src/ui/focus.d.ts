import type {LayoutProps, ViewNode} from './node.js';

export interface FocusScopeProps extends Omit<LayoutProps, 'focusable' | 'autoFocus'> {
  /** Call focus(id) to restore the last eligible control in this group. */
  id: string;
  /** The group uses this layout directly. Defaults to a column. */
  as?: 'row' | 'column';
  /** Wrap unhandled, unmodified arrows within this group. Off by default. */
  arrows?: 'horizontal' | 'vertical';
}
export function FocusScope(props: FocusScopeProps): ViewNode;
