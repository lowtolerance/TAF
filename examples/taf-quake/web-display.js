// For a browser terminal without its own Kitty renderer. TAF's web transport
// sends a complete image in one binary message. Only consume this viewer's
// RGB24/zlib image and delete commands. Pass ordinary bytes to the terminal.
const decoder = new TextDecoder('latin1');
const maxBytes = 1024 * 1024 + 128;
const header = /^\x1b_Ga=T,i=(\d+),p=1,C=1,f=24,o=z,s=(\d+),v=(\d+),c=(\d+),r=(\d+),(?:x=(\d+),y=(\d+),)?/;

async function inflate(data, length) {
  const compressed = Uint8Array.from(atob(data), c => c.charCodeAt(0));
  const stream = new Blob([compressed]).stream().pipeThrough(new DecompressionStream('deflate'));
  const reader = stream.getReader(), output = new Uint8Array(length);
  let offset = 0;
  try {
    for (;;) {
      const {value, done} = await reader.read();
      if (done) break;
      if (offset + value.length > length) throw RangeError('Oversize image');
      output.set(value, offset);
      offset += value.length;
    }
  } finally { await reader.cancel(); }
  if (offset !== length) throw RangeError('Truncated image');
  return output;
}

function parse(text, start, grid) {
  const match = header.exec(text.slice(start));
  if (!match) throw Error('Invalid image header');
  const [, , width, height, cols, rows, left, top] = match.map(Number);
  const cursor = /\x1b\[(\d+);(\d+)H$/.exec(text.slice(0, start));
  const x = cursor ? Number(cursor[2]) - 1 : left;
  const y = cursor ? Number(cursor[1]) - 1 : top;
  if (!(width > 0 && width <= 8192 && height > 0 && height <= 8192 && width * height <= 524288 &&
    cols > 0 && rows > 0 && x >= 0 && y >= 0 && x + cols <= grid.cols && y + rows <= grid.rows)) {
    throw RangeError('Invalid image dimensions');
  }
  const chunk = /q=2,m=([01]);([A-Za-z0-9+/=]{1,4096})\x1b\\/y;
  const parts = [];
  chunk.lastIndex = start + match[0].length;
  for (;;) {
    const fragment = chunk.exec(text);
    if (!fragment) throw Error('Invalid image data');
    parts.push(fragment[2]);
    if (fragment[1] === '0') break;
    if (!text.startsWith('\x1b_G', chunk.lastIndex)) throw Error('Truncated image data');
    chunk.lastIndex += 3;
  }
  return {width, height, cols, rows, x, y, grid, data:parts.join(''), end:chunk.lastIndex};
}

export function createWebDisplay(canvas, {grid, write, id = 1791, onPaint, onError = () => {}}) {
  const ctx = canvas.getContext('2d', {alpha:false});
  if (!ctx || typeof DecompressionStream !== 'function') throw Error('Browser pixel support unavailable');
  const command = '\x1b_Ga=T,i=' + id + ',';
  const remove = '\x1b_Ga=d,d=I,q=2,i=' + id + ';\x1b\\';
  let pending, busy = false, generation = 0;
  function clear() {
    generation++;
    pending = undefined;
    canvas.hidden = true;
  }
  clear();

  // Retain only one in-flight frame and its newest replacement. A delete or
  // resize also invalidates an in-flight decode before it reaches the canvas.
  async function paint() {
    if (busy) return;
    busy = true;
    try {
      while (pending) {
        const version = generation, frame = pending;
        pending = undefined;
        const {width, height, cols, rows, x, y} = frame;
        try {
          const rgb = await inflate(frame.data, width * height * 3);
          if (version !== generation) continue;
          const size = grid();
          if (frame.grid.cols !== size.cols || frame.grid.rows !== size.rows) continue;
          if (canvas.width !== width) canvas.width = width;
          if (canvas.height !== height) canvas.height = height;
          const image = ctx.createImageData(width, height);
          for (let src = 0, dest = 0; src < rgb.length;) {
            image.data[dest++] = rgb[src++];
            image.data[dest++] = rgb[src++];
            image.data[dest++] = rgb[src++];
            image.data[dest++] = 255;
          }
          ctx.putImageData(image, 0, 0);
          Object.assign(canvas.style, {
            left:100 * x / size.cols + '%', top:100 * y / size.rows + '%',
            width:100 * cols / size.cols + '%', height:100 * rows / size.rows + '%',
          });
          canvas.hidden = false;
          onPaint?.();
        } catch (error) {
          if (version === generation) {
            canvas.hidden = true;
            onError(error);
          }
        }
      }
    } finally { busy = false; }
  }

  function packet(buffer) {
    const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
    if (bytes.length > maxBytes || bytes.indexOf(27) < 0) return write(bytes);
    const text = decoder.decode(bytes);
    let offset = 0;
    while (offset < bytes.length) {
      const start = text.indexOf(command, offset);
      const deleted = text.indexOf(remove, offset);
      if (start === -1 && deleted === -1) return write(bytes.subarray(offset));
      if (deleted >= 0 && (start < 0 || deleted < start)) {
        if (deleted > offset) write(bytes.subarray(offset, deleted));
        clear();
        offset = deleted + remove.length;
      } else {
        if (start > offset) write(bytes.subarray(offset, start));
        try {
          pending = parse(text, start, grid());
          offset = pending.end;
          void paint();
        } catch (error) {
          clear();
          return onError(error);
        }
      }
    }
  }
  return {packet, clear};
}
