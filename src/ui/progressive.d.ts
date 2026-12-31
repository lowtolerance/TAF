import type {Theme} from './theme.js';
export {blockPair} from '../term/block-pair.js';

export type PresentationTier = 'ansi16' | 'indexed256' | 'truecolor' | 'graphics';
export type PresentationMode = 'text' | 'kitty' | 'sixel' | 'web';
export interface PresentationCapabilities {
  readonly encoding?: 'cp437' | 'utf8';
  readonly color?: 0 | 16 | 256 | 'truecolor';
  readonly plain?: boolean;
  readonly cells?: boolean;
  readonly graphicsDisabled?: boolean;
}
/** Select artwork. Only pass a graphics mode already authorized by the host. */
export function presentationTier(caps?: PresentationCapabilities, mode?: PresentationMode): PresentationTier;
/** Select the app's interface palette on each redraw. 0 = ANSI 16, 1 = indexed,
 * 2 = truecolor, 3 = truecolor terminal graphics accents. This does not
 * authorize images. Use presentationTier for artwork. */
export function interfaceTier(caps?: PresentationCapabilities & {
  readonly graphicsMode?: PresentationMode;
}): 0 | 1 | 2 | 3;
/** Get a built-in theme for the current host. Classic displays use only eight
 * backgrounds. Plain readers receive mono. The default preset is ocean. */
export function interfaceTheme(caps?: PresentationCapabilities,
  preset?: 'ocean' | 'amber' | 'contrast' | 'mono'): Theme;
/** Ordered choices starting with ANSI 16. A negotiated graphics mode adds
 * pixels independently of the available text colors. Recheck on redraw. */
export function presentationTiers(caps?: PresentationCapabilities, mode?: PresentationMode): readonly PresentationTier[];
/** Compile immutable role patches. Plain readers always receive the mono theme. */
export function createProgressiveTheme(layers: {
  ansi16: Theme;
  indexed256?: Theme;
  truecolor?: Theme;
  graphics?: Theme;
}): (caps?: PresentationCapabilities, mode?: PresentationMode) => Theme;
