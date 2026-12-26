import type { Style } from './node.js';

export type ThemeRole = 'base' | 'box' | 'title' | 'field' | 'button' | 'status' |
  'progress' | 'focus' | 'selected' | 'header' | 'error' | 'disabled' | 'placeholder';
export type Theme = Readonly<Partial<Record<ThemeRole, Readonly<Style>>>>;
export function createTheme(overrides?: Theme, base?: Theme): Theme;
export const themes: Readonly<Record<'ocean' | 'amber' | 'contrast' | 'mono', Theme>>;
