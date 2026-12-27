import type {KitLocale} from './workspace-messages.js';
import type {Handler} from './view.js';
import type {ListProps, ViewNode, Tree, TableProps, TableRow, TableColumn} from './node.js';

type Position = Pick<ListProps, 'w' | 'x' | 'y' | 'accessibleLabel' | 'theme' | 'fg' | 'bg' | 'at'> & {
  id: string;
  locale?: KitLocale;
};
export interface TreeNode {
  readonly id: string;
  readonly label: string;
  /** Loaded once, on first expansion. Rejections can be retried. */
  children?(): readonly TreeNode[] | Promise<readonly TreeNode[]>;
}
type TreeOptions = Position & Pick<ListProps, 'h' | 'grow' | 'focusStyle' | 'selectedStyle' | 'overflow' | 'disabled'> & {
  onSelect?: Handler<TreeNode>;
  onActivate?: Handler<TreeNode>;
  onError?(error: unknown, node: TreeNode): void | Promise<void>;
};
export interface TreeViewController {
  readonly selected: TreeNode | undefined;
  render(props: TreeOptions): ViewNode;
}
export function createTreeView(roots: readonly TreeNode[]): TreeViewController;
export type TreeViewProps = TreeOptions & {tree: TreeViewController};
export function TreeView(props: TreeViewProps): ViewNode;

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

export interface GridEntry {
  id:string|number;
  row:TableRow;
  /** Index in the unfiltered source at the time of this event. */
  index:number;
}
export type GridColumn = TableColumn & {searchable?:boolean};
export interface DataGridController {
  readonly selectedKey:string|number|undefined;
  replace(rows:readonly TableRow[]):void;
  resize(column:number,width:number):void;
  render(props:Omit<DataGridProps,'grid'>):ViewNode;
}
export function createDataGrid(options:{
  rows:readonly TableRow[];
  columns:readonly GridColumn[];
  rowKey:string|number|((row:TableRow)=>string|number);
}):DataGridController;
export interface DataGridProps extends Pick<TableProps,'x'|'y'|'w'|'h'|'grow'|'autoFocus'|'disabled'|'header'|'emptyText'|'headerStyle'|'selectedStyle'|'overflow'|'defaultSort'|'sort'|'onSort'|'focusStyle'|'accessibleLabel'|'theme'> {
  id:string;
  grid:DataGridController;
  /** Case-insensitive substring of a searchable column. */
  query?:string;
  /** Use + and - to change the active column width. */
  resizable?:boolean;
  onSelect?:Handler<GridEntry>;
  onActivate?:Handler<GridEntry>;
}
export function DataGrid(props:DataGridProps):ViewNode;

export interface AppShellProps extends PaneSize {
  id:string;
  header?:Pane;
  footer?:Pane;
  sidebar?:Pane;
  children:Pane;
  sideWidth?:number;
  minSide?:number;
  minMain?:number;
  /** Show navigation instead of content when only one pane fits. */
  showSidebar?:boolean;
  onResize?:Handler<number>;
  focused?:string;
  locale?:KitLocale;
  dividerLabel?:string;
}
export function AppShell(props:AppShellProps):ViewNode;
