import { createTheme, themes } from './theme.js';

// A host supplies the result of its graphics negotiation separately. A raw
// palette, terminal name, keyboard protocol or saved setting is never a grant.
export function presentationTier(caps, mode = 'text') {
  if (!caps || caps.plain || caps.encoding === 'cp437' ||
      (caps.color !== 256 && caps.color !== 'truecolor')) return 'ansi16';
  // An exported page draws images itself. Other cell hosts carry only text.
  if (caps.cells && mode === 'web' && !caps.graphicsDisabled) return 'graphics';
  if (!caps.cells && !caps.graphicsDisabled && caps.encoding === 'utf8' &&
      (mode === 'kitty' || mode === 'sixel' || mode === 'web')) return 'graphics';
  return caps.color === 256 ? 'indexed256' : 'truecolor';
}

// A pixel grant adds one choice. It never upgrades the text palette.
// Share immutable lists so callers can ask again on every redraw.
const ansi = Object.freeze(['ansi16']);
const indexed = Object.freeze([...ansi, 'indexed256']);
const rgb = Object.freeze([...indexed, 'truecolor']);
const indexedPixels = Object.freeze([...indexed, 'graphics']);
const rgbPixels = Object.freeze([...rgb, 'graphics']);

export function presentationTiers(caps, mode = 'text') {
  switch (presentationTier(caps, mode)) {
    case 'graphics': return caps.color === 256 ? indexedPixels : rgbPixels;
    case 'truecolor': return rgb;
    case 'indexed256': return indexed;
    default: return ansi;
  }
}

// Compile once. Graphics is an optional overlay on the caller's *actual*
// text palette. A Sixel grant must never turn indexed labels into RGB.
export function createProgressiveTheme({ansi16, indexed256, truecolor, graphics}) {
  if (!ansi16) throw TypeError('Expected an ANSI theme');
  const classic = createTheme(ansi16);
  const indexed = createTheme(indexed256, classic);
  const rgb = createTheme(truecolor, indexed);
  const indexedGraphics = createTheme(graphics, indexed);
  const rgbGraphics = createTheme(graphics, rgb);
  return (caps, mode) => {
    if (caps?.plain) return themes.mono;
    switch (presentationTier(caps, mode)) {
      case 'graphics': return caps.color === 256 ? indexedGraphics : rgbGraphics;
      case 'truecolor': return rgb;
      case 'indexed256': return indexed;
      default: return classic;
    }
  };
}
