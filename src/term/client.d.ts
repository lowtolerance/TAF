import type { Capabilities, Profile } from './caps.js';
import type { BitmapCapabilities } from './bitmap.js';
import type { ByteTransport, TerminalSession, Transport } from '../session/index.js';
import type { AppView } from '../runtime/index.js';

export interface ClientDefinition {
  readonly id: string;
  readonly name: string;
  readonly family: 'classic' | 'modern' | 'vt' | 'mux' | 'basic' | 'virtual' | 'unknown';
  readonly pattern?: RegExp;
}
export interface ClientIdentity extends Omit<ClientDefinition,'pattern'> {
  readonly source: 'term' | 'environment' | 'transport' | 'fallback' | 'cterm' | 'xtversion';
  readonly version?: string;
}
export const clients: readonly ClientDefinition[];
export function identifyClient(term?: string, env?: Record<string,string | undefined>): ClientIdentity;

/** Missing fields mean unknown. An affirmative answer never authorizes an operation. */
export interface ClientFeatures {
  readonly sixel?: boolean;
  readonly cellWidth?: number;
  readonly cellHeight?: number;
  readonly indexedGraphics?: boolean;
  readonly kittyGraphics?: boolean;
  readonly kittyKeyboardFlags?: number;
  readonly focusTracking?: boolean;
  readonly pixelMouse?: boolean;
  readonly sgrMouse?: boolean;
  readonly bracketedPaste?: boolean;
  readonly synchronizedOutput?: boolean;
  readonly ctermRevision?: string;
  readonly fonts?: boolean;
  readonly brightBackground?: boolean;
  readonly palette?: boolean;
  readonly selectFont?: boolean;
  readonly extendedPalette?: boolean;
  readonly mouse?: boolean;
  readonly physicalKeys?: boolean;
  readonly gamepad?: boolean;
}
export interface ClientReport {
  readonly client: ClientIdentity;
  readonly features: ClientFeatures;
  readonly status: 'passive' | 'timeout' | 'complete';
}
export type ClientChoices = Partial<Pick<Profile,'color' | 'encoding' | 'mouse' | 'cellArt'>>;
export type ClientCaps = Capabilities & BitmapCapabilities & {kittyKeyboard?: boolean; pixelMouse?: boolean};
export interface DetectionOptions {
  timeoutMs?: number;
  plain?: boolean;
  choices?: ClientChoices;
  /** Explicit host permissions. Kitty also permits sending the APC query. */
  allow?: {indexedGraphics?: boolean; renderInstructions?: boolean; keyboard?: boolean; pixelMouse?: boolean; mouse?: boolean; sixel?: boolean; kittyGraphics?: boolean};
}
export function clientCaps(base: ClientCaps, choices?: ClientChoices): ClientCaps;
export function inspectClient(transport: Transport): ClientReport;
/** Call once at connect, before constructing TerminalSession. Close on failure. */
export function detectClient(transport: ByteTransport, options?: DetectionOptions): Promise<ClientCaps>;
export interface AudioState {
  readonly supported:boolean;
  readonly effects:boolean;
  readonly music:boolean;
  readonly ambience:boolean;
  readonly blocked:boolean;
  readonly muted:boolean;
}
export interface ViewCapabilities {
  /** Negotiated presentation hint. Does not authorize writes. */
  readonly graphicsMode?: import('../ui/progressive.js').PresentationMode;
  /** Device pixels per cell in an exported page. Use it to choose an image size. */
  readonly cellPixels?: {readonly width: number; readonly height: number};
  readonly linkQuality: 'normal' | 'strained' | 'slow' | 'blocked';
  readonly maxFPS: number;
  readonly audio: AudioState;
  readonly cols: number;
  readonly rows: number;
  readonly encoding: Profile['encoding'];
  readonly color: 0 | Profile['color'];
  readonly plain: boolean;
  readonly reducedMotion: boolean;
  readonly pointer: boolean;
  readonly drag: boolean;
  readonly keyPhases: boolean;
  readonly cells: boolean;
}
/** Read a fresh snapshot on resize. Does not expose endpoint identity or services. */
export function capabilitiesFor(view: AppView | TerminalSession): ViewCapabilities;

export interface ClientDiagnostics {
  readonly schema: 1;
  readonly state: 'open' | 'transfer' | 'closed';
  readonly client: Pick<ClientIdentity,'id'|'family'|'source'>;
  readonly negotiation: Readonly<{status:ClientReport['status'];queryBytes:number;elapsedMs:number}>;
  readonly observed: ClientFeatures;
  readonly effective: ViewCapabilities & {
    readonly pointerMode: 'cells'|'none'|'sgr'|'pixel'|'legacy';
    readonly graphics: import('./bitmap.js').GraphicsMode;
    /** Live session-owned pixel layer. Text when no layer is installed. */
    readonly activeGraphics: import('./bitmap.js').GraphicsMode | 'indexed';
    readonly indexedGraphics?:boolean;
  };
  readonly reasons: readonly string[];
  readonly counters: null | Readonly<NonNullable<TerminalSession['diagnostics']> & {
    /** Local delivery estimate after headroom. Zero without evidence of sustained backlog. */
    estimatedBytesPerSecond:number;
    frames:number;bitmapFrames:number;bitmapReuses:number;bitmapFallbacks:number;frameBytes:number;drains:number;slowDrains:number;maxDrainMs:number;
  }>;
}
/** Host only. Pass the applicable audio service to include its capabilities. */
export function clientDiagnostics(session:TerminalSession,audio?:import('../services/audio.js').Audio):ClientDiagnostics;

/** RBI output for a host that creates its own session, after detection with allow.renderInstructions. */
export function sceneFor(caps:import('./caps.js').Capabilities):Promise<import('./rbi.js').SceneSurface|undefined>;

/** Local stdio only. Detection opts into keyboard, pointer and image negotiation.
 * rbi also lets a client such as Relay draw the session from instructions. */
export function openLocalSession(terminal:ReturnType<typeof import('../transport/stdio.js').stdioTransport>,
  options?:import('../session/index.js').SessionOptions & {detect?:boolean;rbi?:boolean}):Promise<TerminalSession>;

/** SSH or Telnet bytes. Eligible sessions negotiate bitmap grants unless detect is false.
 * rbi also lets a client such as Relay draw the session from instructions. */
export function openRemoteSession(transport:ByteTransport,
  options?:import('../session/index.js').SessionOptions & {detect?:boolean;timeoutMs?:number;rbi?:boolean}):Promise<TerminalSession>;
