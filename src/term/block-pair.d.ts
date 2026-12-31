/** Resolve two ANSI 16 inks for a classic CP437 cell. For distinct bright inks,
 * choose a dark shadow for the lower half. It defaults to bottom & 7. */
export function blockPair(top:number, bottom:number, shadow?:number): Readonly<{
  ch:'▀'|'▄'|'█';
  fg:number;
  bg:number;
}>;
