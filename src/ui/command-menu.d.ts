import type {createCommands} from './commands.js';
import type {ListProps,ViewNode} from './node.js';

type Commands = ReturnType<typeof createCommands>;
export type CommandMenuProps = Omit<ListProps,'items'|'onActivate'|'name'|'validate'|'required'> & {
  commands:Commands;
  empty?:string;
};
export function CommandMenu(props:CommandMenuProps):ViewNode;
export function commandHints(commands:Commands):string[];
