/** Use host-selected opaque identifiers only. Keep payloads and secrets out of decisions. */
export interface AuditEvent {
  readonly action:'review'|'apply'|'launch'|'service'|'close'|'revoke';
  readonly outcome:'allowed'|'denied'|'failed'|'committed';
  readonly actor:string;
  readonly tenant?:string;
  readonly app:string;
  readonly version?:string;
  readonly sha256?:string;
  readonly reviewId?:string;
  readonly publisher?:string;
  readonly keyId?:string;
  readonly source?:string;
  readonly snapshot?:string;
  readonly trustId?:string;
  readonly storeId?:string;
  readonly service?:string;
  readonly operation?:string;
  readonly peer?:string;
  readonly intent?:string;
  readonly intentVersion?:string;
  readonly grants?:readonly string[];
  readonly previousGrants?:readonly string[];
  readonly reason?:string;
}
export interface AuditEntry {
  readonly seq:number;
  /** Host clock in milliseconds since the Unix epoch. Use seq for ordering. */
  readonly timestamp:number;
  readonly previous:string;
  readonly hash:string;
  readonly event:AuditEvent;
}
export interface PermissionAudit {
  record(event:AuditEvent):AuditEntry;
  read():readonly AuditEntry[];
}
/** Use a protected local directory. Keep an external checkpoint for verification across restarts.
 * maxBytes defaults to 4 MiB, with a maximum of 16 MiB. A full log rejects further appends. */
export function openPermissionAudit(file:string,options?:{maxBytes?:number}):PermissionAudit;
