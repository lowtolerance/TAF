import type { Buffer } from 'node:buffer';
import type { Canvas } from './painter.js';

export interface Sauce {
  title: string;
  author: string;
  group: string;
  date: string;
  fileSize: number;
  dataType: number;
  fileType: number;
  width: number;
  height: number;
  ice: boolean;
  font: string;
  comments: string[];
}

export const ART_EXT: RegExp;
export function decodeArt(bytes: Uint8Array): string;
export function parseSauce(bytes: Buffer): {sauce: Sauce | null; data: Buffer};
export function makeSauce(options: Partial<Omit<Sauce,'date' | 'dataType' | 'fileType' | 'font'>> &
  {date?: Date | string | number}): Buffer;
export function renderArt(bytes: Uint8Array): {canvas: Canvas; sauce: Sauce | null; text: string; width: number};
export function renderArtText(text: string, width?: number, trim?: boolean): Canvas;
