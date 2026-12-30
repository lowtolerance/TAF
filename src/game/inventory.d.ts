export interface InventoryItem {
  /** Maximum units per stack. Defaults to one. */
  readonly stack?:number;
  /** Items without a slot cannot be equipped. */
  readonly slot?:string;
}
export type ItemCounts=Readonly<Record<string,number>>;
export interface InventoryOptions {
  readonly items:Readonly<Record<string,InventoryItem>>;
  /** Number of stacks each named container holds, from 1 to 4096. */
  readonly containers:Readonly<Record<string,number>>;
  readonly stock?:Readonly<Record<string,ItemCounts>>;
}
export interface Inventory extends InventoryOptions {
  readonly version:1;
  readonly stock:Readonly<Record<string,ItemCounts>>;
  /** One item per occupied slot. Excluded from the container counts. */
  readonly equipped:Readonly<Record<string,string>>;
}
export function createInventory(options:InventoryOptions):Inventory;
export function restoreInventory(snapshot:unknown):Inventory;
/** Count available units in a known container. */
export function inventoryCount(state:Inventory,container:string,item:string):number;
/** Sorted by item ID, with full stacks first for each ID. */
export function inventoryStacks(state:Inventory,container:string):readonly {
  readonly item:string;readonly count:number;
}[];
/** Debit all inputs, then test the final capacity with the outputs included. */
export function exchangeItems(state:Inventory,container:string,request:{
  take?:ItemCounts;give?:ItemCounts;
}):Inventory|null;
export function addItem(state:Inventory,container:string,item:string,count?:number):Inventory|null;
export function removeItem(state:Inventory,container:string,item:string,count?:number):Inventory|null;
export function moveItem(state:Inventory,from:string,to:string,item:string,count?:number):Inventory|null;
/** Swap the previously worn item into the source container, if it fits. */
export function equipItem(state:Inventory,container:string,item:string):Inventory|null;
export function unequipItem(state:Inventory,slot:string,container:string):Inventory|null;
