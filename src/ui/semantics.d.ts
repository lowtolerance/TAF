export interface SemanticItem {
  role:string;
  label:string;
  focused:boolean;
  disabled:boolean;
  actions:('activate'|'select'|'edit'|'toggle')[];
  language?:string;
  description?:string;
  group?:string;
  /** One-based position among eligible controls in the current scope. */
  focusOrder?:number;
  modal?:true;
  required?:true;
  invalid?:true;
  masked?:true;
  value?:string;
  checked?:boolean;
}
export function renderPlain(items:readonly SemanticItem[]):string;
export function createAnnouncer(options?:{now?:()=>number;intervalMs?:number}):
  (items:readonly SemanticItem[])=>string;
/** Use a separate reader per caller. Return undefined for default terminology. */
export function createReader(options?:{translate?:(token:string,language?:string)=>string|undefined}):
  (items:readonly SemanticItem[])=>{text:string;announcement:string};
