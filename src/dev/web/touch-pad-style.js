// Shared by standalone exports and custom page hosts. Keep rules local to
// the game's key container, including the optional landscape overlay.
export const touchPadStyle = `
[data-taf=keys].touch-pad {
  --pad-size: min(44vw, 29dvh, 190px);
  --pad-base: #172039;
  --pad-ink: #f5f8ff;
  --pad-key: #334363;
  --pad-primary: #ffcb66;
  --pad-accent: #88efde;
  --pad-text: #101b30;
  display: none;
  flex: none;
  grid-template-columns: 1fr 1fr;
  place-items: center;
  gap: 12px 0;
  background: var(--pad-base);
  border-top: 2px solid var(--pad-key);
  padding: 16px 8px;
  touch-action: none;
  user-select: none;
  -webkit-user-select: none;
  -webkit-touch-callout: none;
}
@media (any-pointer: coarse) {
  [data-taf=keys].touch-pad {display: grid}
}
.touch-pad [data-taf=dpad], .touch-pad [data-taf=actions] {
  width: var(--pad-size);
  height: var(--pad-size);
  position: relative;
}
.touch-pad button {
  border: 0;
  padding: 0 3px;
  min-height: 0;
  background: var(--pad-key);
  color: var(--pad-ink);
  font: bold clamp(12px, 3.4vw, 15px)/1.1 system-ui, sans-serif;
  box-shadow: inset 0 2px 0 #ffffff29, 0 4px 0 #070e20;
  touch-action: none;
  overflow-wrap: anywhere;
  -webkit-tap-highlight-color: transparent;
}
.touch-pad [data-taf=dpad] {
  display: grid;
  grid-template: repeat(3, 1fr) / repeat(3, 1fr);
  background: #04091c40;
  border-radius: 50%;
}
.touch-pad [data-taf=dpad]::before {
  content: "";
  grid-area: 2/2;
  margin: -.5px;
  background: radial-gradient(circle, #0003 0 25%, transparent 27%), var(--pad-key);
}
.touch-pad [data-taf=dpad] button {font-size: clamp(18px, 4.8vw, 24px)}
.touch-pad [data-taf-key=up] {grid-area: 1/2; border-radius: 24% 24% 0 0; box-shadow: inset 0 2px 0 #ffffff29}
.touch-pad [data-taf-key=left] {grid-area: 2/1; border-radius: 24% 0 0 24%}
.touch-pad [data-taf-key=right] {grid-area: 2/3; border-radius: 0 24% 24% 0}
.touch-pad [data-taf-key=down] {grid-area: 3/2; border-radius: 0 0 24% 24%; box-shadow: 0 4px 0 #070e20}
.touch-pad [data-taf=actions] button {
  position: absolute;
  width: 44%;
  height: 44%;
  border-radius: 50%;
}
.touch-pad [data-taf=actions] button:first-child {right: 0; bottom: 4%; background: var(--pad-primary); color: var(--pad-text)}
.touch-pad [data-taf=actions] button:only-child {right: 15%; bottom: 19%; width: 60%; height: 60%}
.touch-pad [data-taf=actions] button:nth-child(2) {left: 0; bottom: 22%; background: var(--pad-accent); color: var(--pad-text)}
.touch-pad [data-taf=actions] button:nth-child(3) {right: 14%; top: 0}
.touch-pad [data-taf=actions]:has(:nth-child(4)) button:nth-child(2) {bottom: 4%}
.touch-pad [data-taf=actions]:has(:nth-child(4)) button:nth-child(3) {right: 0}
.touch-pad [data-taf=actions] button:nth-child(4) {left: 0; top: 0}
.touch-pad [data-taf=system] {display: flex; grid-column: 1/-1; gap: 14px}
.touch-pad [data-taf=system] button {width: min(28vw, 116px); min-height: 44px; border-radius: 24px}
.touch-pad button[data-held] {filter: brightness(1.4); box-shadow: inset 0 2px 5px #0006; transform: translateY(2px)}
.touch-pad button:focus-visible {outline: 3px solid var(--pad-ink); outline-offset: 2px}
@media (any-pointer: coarse) and (orientation: landscape) {
  [data-taf=keys].touch-pad {
    --pad-size: min(36vw, 47dvh, 190px);
    position: absolute;
    inset: 0;
    pointer-events: none;
    align-items: end;
    background: none;
    border: 0;
    padding: 0 max(12px,env(safe-area-inset-right)) max(12px,env(safe-area-inset-bottom)) max(12px,env(safe-area-inset-left));
  }
  .touch-pad > div {pointer-events: auto; opacity: .8}
  .touch-pad [data-taf=dpad] {justify-self: start}
  .touch-pad [data-taf=actions] {justify-self: end}
  .touch-pad [data-taf=system] {position: absolute; top: max(8px,env(safe-area-inset-top)); right: max(12px,env(safe-area-inset-right)); gap: 10px}
  .touch-pad [data-taf=system] button {width: min(20vw, 96px)}
}
`;
