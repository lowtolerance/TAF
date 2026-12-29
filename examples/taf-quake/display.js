// Trusted host adapter. The caller owns the TerminalSession and all grants.
import {ansiScene} from './ansi16.js';
import {terminalPacing} from './terminal-pacing.js';
import {presentation} from '../../src/session/presentation.js';
import {adaptiveDisplay} from '@lowtolerance/taf/term/bitmap';
import {capabilitiesFor} from '@lowtolerance/taf/term/client';
import {rgb} from '@lowtolerance/taf/term/screen';
import {pcmStream, validPCM} from './web-audio.js';

function valid(frame) {
  const {width, height, indexed} = frame ?? {};
  return Number.isInteger(width) && width > 0 && width <= 8192 &&
    Number.isInteger(height) && height > 0 && height <= 8192 &&
    width * height <= 524288 && (indexed !== undefined
      ? indexed instanceof Uint8Array && indexed.length === width * height + 768
      : frame.rgba instanceof Uint8Array && frame.rgba.length === width * height * 4);
}

// Reuse one scratch buffer per viewer. TAF fully consumes it during present().
function convert(frame, pixels, palette) {
  const {width, height, indexed} = frame;
  if (pixels?.length !== width * height) pixels = new Uint16Array(width * height);
  const colors = indexed ? palette : pixels;
  const source = indexed ?? frame.rgba;
  const stride = indexed ? 3 : 4;
  for (let i = 0, j = 0; i < colors.length; i++, j += stride) {
    colors[i] = ((source[j] & 248) << 8) | ((source[j + 1] & 252) << 3) | (source[j + 2] >> 3);
  }
  // Expand the native palette once, without allocating intermediate RGBA.
  if (indexed) for (let i = 0; i < pixels.length; i++) pixels[i] = palette[indexed[768 + i]];
  return {width, height, pixels};
}

function reserved(screen, {x, y, w, h}) {
  if (![x, y, w, h].every(Number.isInteger) || x < 0 || y < 0 || w < 1 || h < 1 ||
      x + w > screen.cols || y + h > screen.rows) return false;
  // The caller reserves whole cells. Never erase half of an adjacent wide glyph.
  for (let row = y; row < y + h; row++) {
    const start = row * screen.cols + x;
    if (screen.ch[start] === '' || (x + w < screen.cols && screen.ch[start + w] === '')) return false;
  }
  return true;
}

// Provide an independent text picture under the negotiated overlay. Letterbox
// within the reserved rectangle without clearing dashboard text or the cursor.
function preview(screen, {width, height, pixels}, {x, y, w, h}) {
  const scale = Math.min(w / width, 2 * h / height);
  const cols = Math.max(1, Math.round(width * scale));
  const rows = Math.max(1, Math.round(height * scale / 2));
  const left = x + Math.floor((w - cols) / 2), top = y + Math.floor((h - rows) / 2);
  function sample(col, row) {
    const u = Math.floor((col + 0.5) * width / cols);
    const v = Math.floor((row + 0.5) * height / (2 * rows));
    const value = pixels[v * width + u];
    return rgb((value >> 11) * 255 / 31, ((value >> 5) & 63) * 255 / 63, (value & 31) * 255 / 31);
  }
  screen.fill(x, y, w, h, ' ', {bg:0});
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    screen.set(left + c, top + r, '▀', sample(c, r * 2), sample(c, r * 2 + 1));
  }
}

export function createDisplay(session, {
  terminal, hud, request = 'auto', imageId: id = 1791, webRegion = false, maxBitmapBytes,
  reducedMotion = false, audioService, audioSink, now = () => performance.now(),
} = {}) {
  if (audioService && audioSink) throw TypeError('Choose one audio output');
  const {displayFor=adaptiveDisplay,viewFor=capabilitiesFor,outputs=presentation}=terminal??{};
  const output=outputs.get(session);
  const pace=terminal?.paced && typeof output?.frameBytes==='number'
    ? terminalPacing(()=>{if(!session.closed && !output.blocked())session.control(Buffer.from('\x1b[5n'));})
    : null;
  const display = displayFor(session, {request, id, webRegion, maxBitmapBytes});
  const stream = audioService && !viewFor(session).plain ? pcmStream(audioService) : undefined;
  const palette = new Uint16Array(256);
  let ansi, economy=false, quiet=0;
  let released = false, pixels, last = -Infinity, geometry;

  function draw(frame, description, area) {
    if (released || session.closed || session.transferring) return 'skipped';
    const view = viewFor(session);
    const time=now();
    if(pace && !pace.allow(time,output.blocked()))return 'skipped';
    if (view.linkQuality === 'blocked') return 'skipped';
    if (!valid(frame) || (area && !reserved(session.screen, area))) {
      display.release();
      return 'skipped';
    }
    const size = [view.cols, view.rows, area?.x, area?.y, area?.w, area?.h].join('/');

    const rate = !area && hud && !view.cells && !view.plain
      ? outputs.get(session)?.motionFPS?.() ?? view.maxFPS : view.maxFPS;
    const fps = reducedMotion || view.reducedMotion ? Math.min(3, rate) : rate;
    if (size === geometry && fps > 0 && fps < (hud ? 30 : 60) && time - last < 1000 / fps - (hud && fps>=10 ? 3 : 0)) return 'skipped';

    const bitmap = convert(frame, pixels, palette);
    pixels = bitmap.pixels;
    last = hud && fps>=10 && fps<30 && size===geometry ? Math.max(time-1000/fps*0.6,last+1000/fps) : time;
    geometry = size;
    const before=output?.frameBytes;
    if (!area || view.plain) {
      const graphics=output?.graphics?.();
      if(terminal?.ansi16 && !view.plain && !view.cells && (view.color===16 || pace?.compact)
          && !graphics?.kittyGraphics && !graphics?.sixel){
        if(!ansi){display.release();ansi=ansiScene();}
        ansi(session.screen,bitmap,hud?.(view.cols),view.encoding==='cp437',graphics?.cellWidth||8,graphics?.cellHeight||16,economy);
        session.flush();
        if(pace){
          const bytes=output.frameBytes-before;
          pace.frame(time,bytes);
          // Separate entry and recovery thresholds prevent rapid switching.
          if(bytes>pace.budget/10) {economy=true;quiet=0;}
          else if(bytes<pace.budget/23) {if(++quiet>=5)economy=false;}
          else quiet=0;
        }
        return 'blocks';
      }
      ansi=undefined;economy=false;quiet=0;
      const mode=display.present(bitmap, description, hud?.(view.cols),pace?.compact);
      if(mode!=='skipped')pace?.frame(time,output.frameBytes-before);
      return mode;
    }
    preview(session.screen, bitmap, area);
    session.flush();
    const mode = display.presentRegion(bitmap, area);
    pace?.frame(time,output.frameBytes-before);
    return mode === 'kitty' || mode === 'sixel' ? mode : 'blocks';
  }

  function audio(pcm) {
    if (released || session.closed || session.transferring || !validPCM(pcm) ||
        viewFor(session).plain) return false;
    // Audio can be denied or disappear independently of the input/video loop.
    try {
      if (stream) return stream.push(pcm);
      return typeof audioSink === 'function' && audioSink(pcm) !== false;
    } catch { return false; }
  }

  function release() {
    if (released) return;
    released = true;
    session.signal.removeEventListener('abort', release);
    pixels = undefined;
    stream?.stop();
    display.release();
  }
  if (session.closed) release();
  else session.signal.addEventListener('abort', release, {once:true});
  return {
    present:(frame, description = 'Quake') => draw(frame, description),
    presentRegion:(frame, area, description = 'Watching Quake') =>
      area ? draw(frame, description, area) : 'skipped',
    reply:key=>pace?.reply(key,now()),
    audio, release,
  };
}
