// Trusted host adapter. The caller owns the TerminalSession and all grants.
import {adaptiveDisplay} from '@lowtolerance/taf/term/bitmap';
import {capabilitiesFor} from '@lowtolerance/taf/term/client';
import {rgb} from '@lowtolerance/taf/term/screen';
import {pcmStream, validPCM} from './web-audio.js';

function valid(frame) {
  const {width, height, rgba} = frame ?? {};
  return Number.isInteger(width) && width > 0 && width <= 8192 &&
    Number.isInteger(height) && height > 0 && height <= 8192 &&
    width * height <= 524288 && rgba instanceof Uint8Array && rgba.length === width * height * 4;
}

// Reuse one scratch buffer per viewer. TAF fully consumes it during present().
function convert({width, height, rgba}, pixels) {
  if (pixels?.length !== width * height) pixels = new Uint16Array(width * height);
  for (let i = 0, j = 0; i < pixels.length; i++, j += 4) {
    pixels[i] = ((rgba[j] & 248) << 8) | ((rgba[j + 1] & 252) << 3) | (rgba[j + 2] >> 3);
  }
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
function preview(screen, {width, height, rgba}, {x, y, w, h}) {
  const scale = Math.min(w / width, 2 * h / height);
  const cols = Math.max(1, Math.round(width * scale));
  const rows = Math.max(1, Math.round(height * scale / 2));
  const left = x + Math.floor((w - cols) / 2), top = y + Math.floor((h - rows) / 2);
  function sample(col, row) {
    const u = Math.floor((col + 0.5) * width / cols);
    const v = Math.floor((row + 0.5) * height / (2 * rows));
    const i = (v * width + u) * 4;
    return rgb(rgba[i], rgba[i + 1], rgba[i + 2]);
  }
  screen.fill(x, y, w, h, ' ', {bg:0});
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    screen.set(left + c, top + r, '▀', sample(c, r * 2), sample(c, r * 2 + 1));
  }
}

export function createDisplay(session, {
  request = 'auto', imageId: id = 1791, webRegion = false, maxBitmapBytes,
  reducedMotion = false, audioService, audioSink, now = () => performance.now(),
} = {}) {
  if (audioService && audioSink) throw TypeError('Choose one audio output');
  const display = adaptiveDisplay(session, {request, id, webRegion, maxBitmapBytes});
  const stream = audioService && !capabilitiesFor(session).plain ? pcmStream(audioService) : undefined;
  let released = false, pixels, last = -Infinity, geometry;

  function draw(frame, description, area) {
    if (released || session.closed || session.transferring) return 'skipped';
    const view = capabilitiesFor(session);
    if (view.linkQuality === 'blocked') return 'skipped';
    if (!valid(frame) || (area && !reserved(session.screen, area))) {
      display.release();
      return 'skipped';
    }
    const size = [view.cols, view.rows, area?.x, area?.y, area?.w, area?.h].join('/');
    const time = now();
    const fps = reducedMotion || view.reducedMotion ? Math.min(3, view.maxFPS) : view.maxFPS;
    if (size === geometry && fps > 0 && fps < 60 && time - last < 1000 / fps) return 'skipped';

    const bitmap = convert(frame, pixels);
    pixels = bitmap.pixels;
    last = time;
    geometry = size;
    if (!area || view.plain) return display.present(bitmap, description);
    preview(session.screen, frame, area);
    session.flush();
    const mode = display.presentRegion(bitmap, area);
    return mode === 'kitty' || mode === 'sixel' ? mode : 'blocks';
  }

  function audio(pcm) {
    if (released || session.closed || session.transferring || !validPCM(pcm) ||
        capabilitiesFor(session).plain) return false;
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
    audio, release,
  };
}
