import type {ScreenSnapshot} from '../term/screen.js';
import type {KeyInput} from '../term/input.js';
import type {PreviewSessionOptions} from '../dev/embedded.js';

export type DeviceId = 'esp32s3'|'oled'|'square'|'tft'|'eink'|'linux'|'lcd';
export type DeviceControl = 'up'|'down'|'left'|'right'|'select'|'back'|'next'|'previous'|'cw'|'ccw';

export interface DeviceProfile {
  readonly id:DeviceId;
  readonly label:string;
  readonly width:number;
  readonly height:number;
  readonly cellWidth:number;
  readonly cellHeight:number;
  readonly cols:number;
  readonly rows:number;
  /** Estimated packed screen storage, excluding fonts and drawing buffers. */
  readonly bytesPerCell:number;
  readonly mono:boolean;
  readonly reducedMotion:boolean;
  readonly controls:readonly DeviceControl[];
  readonly display:Readonly<NonNullable<PreviewSessionOptions['display']>>;
}

export const deviceProfiles:readonly DeviceProfile[];
/** Look up a built-in profile. Unknown IDs throw RangeError. */
export function deviceProfile(id:string):DeviceProfile;
/** One debounced tap or detent. Unknown controls are ignored. */
export function deviceKey(control:string):KeyInput|undefined;
/** Project a matching cell grid onto a built-in display without mutating the input. */
export function simulateFrame<T extends ScreenSnapshot>(frame:T,profile:DeviceProfile):T;
