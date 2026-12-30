/** Integer ticks while recording. Interpolation may return a fractional tick. */
export interface GhostPoint {
  readonly tick:number;
  readonly x:number;
  readonly y:number;
  readonly z?:number;
}
export interface GameGhost {
  readonly game:string;
  readonly seed:number|string;
  readonly points:readonly GhostPoint[];
}
/** Detach and freeze a sequence of 1–4096 samples in strictly increasing tick order. */
export function createGhost(recording:GameGhost):GameGhost;
/** Return null before or after the recording. Interpolate between samples. */
export function sampleGhost(ghost:GameGhost,tick:number):GhostPoint|null;

export interface CompetitionScore {
  readonly player:string;
  readonly score:number;
  readonly ghost?:GameGhost;
}
export interface BoardScore extends CompetitionScore {
  readonly board:string;
}
export interface CompetitionStanding extends BoardScore {
  /** One-based. Equal scores share rank. */
  readonly rank:number;
}
export interface CompetitionPacket {
  readonly version:1;
  readonly game:string;
  readonly season:string;
  readonly board:string;
  readonly seed?:number|string;
  readonly revision:number;
  readonly results:readonly CompetitionScore[];
}
export interface CompetitionSnapshot {
  readonly version:1;
  readonly local:CompetitionPacket;
  readonly peers:readonly CompetitionPacket[];
}
export interface Competition {
  /** Use the host's account ID. Only a strictly higher safe integer replaces a best. */
  submit(player:string,score:number,ghost?:GameGhost):boolean;
  withdrawGhost(player:string):boolean;
  /** Local results only. A relay cannot claim authority over peers' results. */
  publish():CompetitionPacket;
  /** The host supplies the authenticated board identity independently of the packet. */
  receive(sourceBoard:string,packet:unknown):boolean;
  standings():readonly CompetitionStanding[];
  snapshot():CompetitionSnapshot;
}
export type VerifyScore=(result:BoardScore)=>boolean;
export function createCompetition(options:{
  game:string;
  season:string;
  board:string;
  /** When present the challenge seed must match in every packet and trail. */
  seed?:number|string;
  /** Synchronous host policy. Called on each new or changed score. */
  verify?:VerifyScore;
}):Competition;
/** Use trusted host storage. Reattach the host policy, which checks all restored scores. */
export function restoreCompetition(snapshot:unknown,options?:{verify?:VerifyScore}):Competition;
