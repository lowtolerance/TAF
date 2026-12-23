export interface SemanticItem {
  role:string;
  label:string;
  focused:boolean;
  disabled:boolean;
  actions:('activate'|'select'|'edit'|'toggle')[];
  masked?:true;
  value?:string;
  checked?:boolean;
}
export function renderPlain(items:readonly SemanticItem[]):string;
export function createAnnouncer(options?:{now?:()=>number;intervalMs?:number}):
  (items:readonly SemanticItem[])=>string;
