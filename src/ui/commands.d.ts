import type {KeyInput} from '../term/input.js';
type Signal = typeof globalThis extends {AbortSignal:{prototype:infer S}} ? S : never;
export interface CommandInfo {id:string; label:string; key?:string}
export interface Command extends CommandInfo {
  enabled?():boolean;
  run(signal?:Signal):void | Promise<void>;
}
export function createCommands(entries:Iterable<Command>,options?:{signal?:Signal}):{
  list():CommandInfo[];
  invoke(id:string):Promise<boolean>;
  dispatch(key:KeyInput):Promise<boolean>;
};
