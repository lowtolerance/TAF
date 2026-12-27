/** Frame one printable ASCII APC body. Throws on anything that could end it early. Host only. */
export function apc(body:string):string;
/** Frame a SyncTERM command such as `Q;JXL`. */
export function syncterm(body:string):string;
/** Low-level reply framing. TerminalSession already owns one per connection. */
export function controlStrings(options:{
  consume:(sequence:string)=>boolean;
  output:(data:string|Uint8Array)=>void;
  waiting?:()=>boolean;
  clock?:Pick<typeof globalThis,'setTimeout'|'clearTimeout'>;
}):{input(data:string|Uint8Array):void;flush():void;reset():void};
