import type { Socket } from 'node:net';
import type { EventEmitter } from 'node:events';
import type { Buffer } from 'node:buffer';
import type { ByteTransport } from '../session/index.js';

export interface Authentication {
  method: 'password' | 'keyboard-interactive';
  username: string;
  password?: string;
  /** Only for keyboard-interactive. Await each hidden challenge before the next. */
  prompt?: (question: string) => Promise<string>;
  remote: string;
  signal: AbortSignal;
}

type Decision<P> = boolean | {allow: boolean; principal?: P};
export interface PublicKeyRequest {
  username: string;
  remote: string;
  signal: AbortSignal;
  /** Public key type. RSA is allowed only with SHA-2 signatures. */
  algorithm: 'ssh-ed25519' | 'ecdsa-sha2-nistp256' | 'ecdsa-sha2-nistp384' | 'ecdsa-sha2-nistp521' | 'ssh-rsa';
  /** OpenSSH SHA256: fingerprint of the offered SSH key bytes. */
  fingerprint: string;
  /** A signature was supplied. TAF still needs to verify it. */
  signed: boolean;
}

/** The subset of a trusted, parsed ssh2 public key used by the adapter. */
export interface SSHPublicKey {
  type: string;
  isPrivateKey(): boolean;
  getPublicSSH(): Buffer;
  verify(blob: Buffer, signature: Buffer, hashAlgo?: string): boolean | Error;
}

export type PublicKeyDecision<P> = false | undefined | {
  key: SSHPublicKey;
  principal: NonNullable<P>;
};

export interface SSHOptions<K, P> {
  Server: new (options: {hostKeys: K[]; keepaliveInterval: number; keepaliveCountMax: number}) =>
    EventEmitter & { injectSocket(socket: Socket): unknown };
  hostKeys: K[];
  setupMs?: number;
  authenticate?(request: Authentication): Decision<P> | Promise<Decision<P>>;
  /** Check current account policy on each probe and signed request. */
  authorizePublicKey?(request: PublicKeyRequest): PublicKeyDecision<P> | Promise<PublicKeyDecision<P>>;
}

export function sshTransport<K, P = unknown>(
  socket: Socket, options: SSHOptions<K, P>,
  onConnect: (transport: ByteTransport, principal?: P) => void | Promise<void>
): void;
