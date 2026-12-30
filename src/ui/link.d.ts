import type { Navigation } from './routes.js';
import type { ButtonProps, Tree } from './node.js';
export type LinkProps = Omit<ButtonProps,'label'|'onActivate'|'submit'|'reset'> & {
  id:string
  navigation:Pick<Navigation,'open'>
  to:string
  children:string
  onError:(error:unknown)=>void
  onUnavailable?:()=>void
}
export function Link(props:LinkProps):Tree
