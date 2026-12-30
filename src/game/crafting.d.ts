import type {Inventory} from './inventory.js';

export interface Recipe {
  readonly ingredients:Readonly<Record<string,number>>;
  readonly products:Readonly<Record<string,number>>;
  /** Omit to exchange instantly. A positive duration is per unit. */
  readonly ticks?:number;
}
export interface WorkshopState {
  readonly version:1;
  readonly inventory:Inventory;
  readonly job:Readonly<{container:string;recipe:string;count:number;remaining:number}>|null;
}
export interface Workshop {
  readonly recipes:Readonly<Record<string,Recipe>>;
  open(inventory:Inventory):WorkshopState;
  restore(snapshot:unknown):WorkshopState;
  /** Returns null for insufficient materials, no space, or a busy workshop. */
  start(state:WorkshopState,container:string,recipe:string,count?:number):WorkshopState|null;
  advance(state:WorkshopState,ticks?:number):WorkshopState;
  /** Refund an unfinished job. */
  cancel(state:WorkshopState):WorkshopState|null;
  /** Deliver the products of a finished job. */
  collect(state:WorkshopState):WorkshopState|null;
}
export function createWorkshop(recipes:Readonly<Record<string,Recipe>>):Workshop;
