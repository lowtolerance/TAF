import { DEFAULT, BOLD, REVERSE, DIM, UNDERLINE } from '../term/screen.js';

function validColor(c) {
  return Number.isInteger(c) && ((c >= DEFAULT && c <= 255) || (c >= 0x1000000 && c <= 0x1ffffff));
}

export function checkStyle(fg, bg, at) {
  if (!validColor(fg) || !validColor(bg) || !Number.isInteger(at) || at < 0 || at > 255)
    throw new RangeError('Invalid cell style');
}

export function inherit(parent, {fg = parent.fg, bg = parent.bg, at = parent.at}) {
  checkStyle(fg, bg, at);
  return {fg, bg, at};
}

const roles = new Set(['base','box','title','field','button','status','progress',
  'focus','selected','header','error','disabled','placeholder']);

// Copy each role. A child scope can override just one channel of a palette.
export function createTheme(overrides = {}, base = {}) {
  const theme = {};
  for (const source of [base, overrides]) {
    if (!source || typeof source !== 'object' || Array.isArray(source))
      throw new TypeError('Expected a theme object');
    for (const [role, style] of Object.entries(source)) {
      if (!roles.has(role) || !style || typeof style !== 'object' || Array.isArray(style))
        throw new TypeError('Invalid theme role: ' + role);
      const merged = {...theme[role], ...style};
      if (Object.keys(merged).some(k => !['fg','bg','at'].includes(k)))
        throw new TypeError('Invalid theme style: ' + role);
      inherit({fg:DEFAULT,bg:DEFAULT,at:0}, merged);
      theme[role] = Object.freeze(merged);
    }
  }
  return Object.freeze(theme);
}

export const themes = Object.freeze({
  ocean:createTheme({
    base:{fg:7,bg:0}, box:{fg:6}, title:{fg:14,at:BOLD}, field:{fg:15,bg:0},
    button:{fg:14}, status:{fg:15,bg:1}, progress:{fg:6}, focus:{fg:0,bg:14},
    selected:{fg:15,bg:4}, header:{fg:11}, error:{fg:9,at:BOLD}, disabled:{fg:8},
    placeholder:{fg:8},
  }),
  amber:createTheme({
    base:{fg:11,bg:0}, box:{fg:3}, title:{fg:11,at:BOLD}, field:{fg:11,bg:0},
    button:{fg:11}, status:{fg:0,bg:3}, progress:{fg:3}, focus:{fg:0,bg:11},
    selected:{fg:0,bg:3}, header:{fg:3,at:BOLD}, error:{fg:15,bg:1}, disabled:{fg:8},
    placeholder:{fg:3},
  }),
  contrast:createTheme({
    base:{fg:15,bg:0}, title:{fg:11,at:BOLD}, header:{fg:11,at:UNDERLINE},
    focus:{fg:0,bg:11,at:BOLD}, selected:{fg:0,bg:15}, status:{fg:0,bg:15},
    error:{fg:11,at:BOLD|UNDERLINE}, disabled:{fg:7}, placeholder:{fg:7},
  }),
  mono:createTheme({
    base:{fg:DEFAULT,bg:DEFAULT}, title:{at:BOLD}, status:{at:REVERSE},
    focus:{at:REVERSE}, selected:{at:UNDERLINE}, header:{at:BOLD},
    error:{at:BOLD|UNDERLINE}, disabled:{at:DIM}, placeholder:{at:DIM},
  }),
});

export function roleStyle({type,theme,message}) {
  if (type === 'input' || type === 'editor' || type === 'table') return theme.field ?? {};
  if (type === 'formError' && message) return theme.error ?? {fg:9};
  return theme[type] ?? {};
}
