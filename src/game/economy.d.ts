import type {Inventory,ItemCounts} from './inventory.js';

export type Balances=Readonly<Record<string,number>>;
export interface TraderOptions {
  readonly inventory:Inventory;
  /** Integer minor units by currency. Include zero for each accepted currency. */
  readonly balances:Balances;
}
export type PriceList=Readonly<Record<string,{
  readonly currency:string;
  /** Amount charged to the hero per unit. Omit to disallow purchases. */
  readonly buy?:number;
  /** Amount paid to the hero per unit. Omit to disallow sales. */
  readonly sell?:number;
}>>;
export interface Trader extends TraderOptions {
  readonly version:1;
  readonly prices?:never;
}
export interface Vendor extends TraderOptions {
  readonly version:1;
  readonly prices:PriceList;
}
export interface TradeOffer {
  /** Source and destination for this participant. */
  readonly container:string;
  readonly items?:ItemCounts;
  readonly money?:Balances;
}
export interface ShopRequest {
  readonly item:string;
  readonly count?:number;
  /** Hero container. */
  readonly container:string;
  /** Vendor container. */
  readonly store:string;
}
export interface ShopResult {
  readonly hero:Trader;
  readonly vendor:Vendor;
}
export function createTrader(options:TraderOptions):Trader;
export function createVendor(options:TraderOptions & {prices:PriceList}):Vendor;
export function restoreTrader(value:unknown):Trader;
export function restoreVendor(value:unknown):Vendor;
/** Exchange two host-approved offers in one operation. */
export function trade(left:Trader,right:Trader,request:{
  left:TradeOffer;right:TradeOffer;
}):{readonly left:Trader;readonly right:Trader}|null;
export function buyItem(hero:Trader,vendor:Vendor,request:ShopRequest):ShopResult|null;
export function sellItem(hero:Trader,vendor:Vendor,request:ShopRequest):ShopResult|null;
