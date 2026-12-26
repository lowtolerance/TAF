import type {KeyObject} from 'node:crypto';

export interface PublisherTrust {
  readonly schema:1;
  readonly publishers:readonly {
    readonly id:string;
    /** Exclusive application IDs or whole-segment namespace prefixes. */
    readonly namespaces:readonly string[];
    readonly sources:readonly string[];
    /** Ed25519 public keys in SPKI PEM format. */
    readonly keys:readonly string[];
  }[];
  /** Lowercase SHA-256 fingerprints of revoked SPKI DER public keys. */
  readonly revoked?:readonly string[];
}

export interface SnapshotSignature {
  readonly schema:1;
  readonly source:string;
  readonly publisher:string;
  readonly sha256:string;
  readonly keyId:string;
  /** Exclusive expiry in Unix epoch milliseconds. */
  readonly expiresAt:number;
  readonly signature:string;
}

export interface PublisherProof {
  readonly keyId:string;
  readonly expiresAt:number;
  /** SHA-256 over the normalized operator trust policy. */
  readonly trustId:string;
}

/** Sign a validated snapshot using an operator-supplied Ed25519 private KeyObject. */
export function signSnapshot(file:string,privateKey:KeyObject,options:{expiresAt:number}):SnapshotSignature;
/** Validate exact snapshot bytes, publisher, source, namespaces, revocation and expiry. */
export function verifySnapshot(file:string,signature:SnapshotSignature,trust:PublisherTrust,
  options?:{now?:number}):PublisherProof;
