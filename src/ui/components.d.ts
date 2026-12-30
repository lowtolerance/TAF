import type { Tree } from './node.js';

export type StateUpdate<T> = T | ((previous:T) => T);
export type Dispatch<A> = (action:A) => void;
export type Dependencies = readonly unknown[];
export interface Context<T> {
  readonly defaultValue: T;
  readonly Provider: (props: {value:T; children?:Tree}) => Tree;
}
export function createContext<T>(defaultValue:T): Context<T>;
export function useContext<T>(context:Context<T>): T;
export function useState<T>(initial:T | (() => T)): [T, Dispatch<StateUpdate<T>>];
export function useReducer<S,A>(reducer:(state:S,action:A)=>S, initial:S): [S, Dispatch<A>];
export function useReducer<S,A,I>(reducer:(state:S,action:A)=>S, initial:I, init:(value:I)=>S): [S, Dispatch<A>];
export function useRef<T>(initial:T): {current:T};
export function useMemo<T>(factory:()=>T, deps?:Dependencies): T;
export function useEffect(setup:()=>void | (()=>void), deps?:Dependencies): void;
export function useContainerSize(): import('./responsive.js').ContainerSize;
export function useViewportSize(): import('./responsive.js').ContainerSize;
