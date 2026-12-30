// Packs are inert data. The browser and terminal host share the same compiler.
// Callers choose a presentation tier independently of the simulation.
import {createSprite,createTilemap} from '../2d/index.js';
import {PALETTE16} from '../term/caps.js';
import {decodeCP437} from '../term/cp437.js';
import {indexedRGB} from '../term/palette.js';
import {charWidth} from '../term/width.js';

const tiers = ['ansi16','indexed256','truecolor','graphics'];
const classic = new Set(decodeCP437(Uint8Array.from({length:222},(_,i)=>i<94 ? 33+i : 34+i)));
const integer = (n,max) => Number.isInteger(n) && n>=0 && n<=max;
const rgb = n => indexedRGB(n,PALETTE16) & 0xffffff;

function check(ok,where) {
  if (!ok) throw TypeError('Invalid game asset: '+where);
}

function fields(obj,where,allowed) {
  check(obj && typeof obj==='object' && !Array.isArray(obj),where);
  if (allowed) for (const key of Object.keys(obj))
    check(allowed.includes(key),where+' field '+key.slice(0,64));
}

function art(spec) {
  if (spec.rows===undefined && spec.palette===undefined) return;
  fields(spec.palette,'palette');
  const keys = Object.keys(spec.palette);
  check(keys.length<=4096,'palette length');
  for (const key of keys)
    check(key!==' ' && key.length<=2 && [...key].length===1 && integer(spec.palette[key],0xffffff),'palette entry');
  return createSprite(spec);
}

function checkGlyph(glyph,ansi) {
  check(typeof glyph==='string' && glyph.length<=2 && [...glyph].length===1 &&
    !/[\p{C}\p{M}\s]/u.test(glyph) && charWidth(glyph)===1 &&
    (!ansi || classic.has(glyph)),ansi ? 'CP437 glyph' : 'single-cell glyph');
}

// Only needed at load time, once per hand-authored truecolor accent.
function indexed(color) {
  let nearest=16, distance=Infinity;
  for (let i=16;i<256;i++) {
    const value = rgb(i);
    const d = 2*((value>>16)-(color>>16))**2 +
      4*((value>>8&255)-(color>>8&255))**2 + 3*((value&255)-(color&255))**2;
    if (d<distance) { nearest=i; distance=d; }
  }
  return nearest;
}

const variantFields = ['glyph','fg','rows','palette'];
function compileSprite(spec) {
  fields(spec,'sprite',[...variantFields,'variants']);
  checkGlyph(spec.glyph,true);
  check(integer(spec.fg,15),'ANSI 16 foreground');
  const {variants={}} = spec;
  fields(variants,'variants',tiers);
  const base = art(spec), compiled = new Map();
  for (const tier of tiers) {
    const override = variants[tier]===undefined ? {} : variants[tier];
    fields(override,tier,variantFields);
    const glyph = override.glyph===undefined ? spec.glyph : override.glyph;
    checkGlyph(glyph,tier==='ansi16');
    let fg = override.fg;
    if (tier==='ansi16') {
      if (fg===undefined) fg=spec.fg;
      check(integer(fg,15),'ANSI 16 foreground');
    } else if (tier==='indexed256') {
      if (fg===undefined) {
        const accent = variants.truecolor?.fg;
        fg = integer(accent,0xffffff) ? indexed(accent) : spec.fg;
      }
      check(integer(fg,255),'indexed foreground');
    } else {
      if (fg===undefined) fg = tier==='graphics' ? compiled.get('truecolor').cell.fg & 0xffffff : rgb(spec.fg);
      check(integer(fg,0xffffff),'RGB foreground');
      fg |= 0x1000000;
    }
    const cell = Object.freeze({glyph,fg});
    // Shared art stays full precision until Renderer2D applies lights and
    // quantizes the whole frame. A glyph alone also gets a visible pixel.
    const sprite = art(override) ?? base ?? createSprite({rows:['x'],palette:{x:rgb(fg)}});
    compiled.set(tier,{cell,sprite});
  }
  return compiled;
}

function lookup(table,id) {
  const value = table.get(id);
  if (!value) throw RangeError('Unknown game asset: '+String(id).slice(0,64));
  return value;
}

function compile(pack) {
  check(typeof pack==='string' && pack.length<=4194304,'pack size or type');
  const source = JSON.parse(pack);
  fields(source,'pack',['version','sprites','maps','animations']);
  check(source.version===1,'pack version');
  const {sprites,maps={},animations={}} = source;
  fields(sprites,'sprites');
  fields(maps,'maps');
  fields(animations,'animations');
  const ids = Object.keys(sprites), mapIds = Object.keys(maps), clips = Object.keys(animations);
  check(ids.length && ids.length+mapIds.length+clips.length<=4096,'asset count');
  for (const id of [...ids,...mapIds,...clips]) check(/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/.test(id),'asset id');

  const compiled = new Map();
  for (const id of ids) compiled.set(id,compileSprite(sprites[id]));
  function resolve(id,tier) {
    check(tiers.includes(tier),'presentation tier');
    return lookup(compiled,id).get(tier);
  }

  // Each clip maps a simulation tick to a sprite ID. The same frame drives
  // the cell and image paths, independent of redraw rate and wall clock.
  const timelines = new Map();
  for (const id of clips) {
    const clip = animations[id];
    fields(clip,'animation',['frames','loop']);
    const {frames,loop=true} = clip;
    check(typeof loop==='boolean' && Array.isArray(frames) && frames.length>0 &&
      frames.length<=4096,'animation frames');
    let duration=0;
    const ends = frames.map(frame=>{
      fields(frame,'animation frame',['sprite','ticks']);
      lookup(compiled,frame.sprite);
      check(integer(frame.ticks,65535) && frame.ticks>0,'animation duration');
      return duration+=frame.ticks;
    });
    timelines.set(id,tick=>{
      check(Number.isSafeInteger(tick) && tick>=0,'animation tick');
      const t = loop ? tick%duration : Math.min(tick,duration-1);
      let lo=0, hi=ends.length-1;
      while (lo<hi) {
        const mid = (lo+hi)>>1;
        if (t<ends[mid]) hi=mid;
        else lo=mid+1;
      }
      return frames[lo].sprite;
    });
  }

  const layouts = new Map();
  function tilemap(id,tier='ansi16') {
    const layout = lookup(layouts,id);
    return createTilemap({...layout,tiles:layout.tiles.map(name=>resolve(name,tier).sprite)});
  }
  for (const id of mapIds) {
    const layout = maps[id];
    fields(layout,'map',['cols','rows','tiles','cells']);
    check(Array.isArray(layout.tiles) && layout.tiles.length<=256 && Array.isArray(layout.cells),'map data');
    layouts.set(id,layout);
    // Validate even variants that no current client has selected. A future
    // promotion must never discover a broken dependency or mismatched tile.
    for (const tier of tiers) tilemap(id,tier);
  }

  return {
    resolve,tilemap,frame:(id,tick)=>lookup(timelines,id)(tick),
    tile(id,x,y) {
      const {cols,rows,tiles,cells} = lookup(layouts,id);
      check(integer(x,cols-1) && integer(y,rows-1),'tile coordinates');
      const i = cells[y*cols+x];
      return i===-1 ? null : tiles[i];
    },
  };
}

export function packGameAssets(source) {
  const pack = JSON.stringify(source);
  compile(pack);
  return pack;
}

export function loadGameAssets(pack) {
  let current = compile(pack);
  return Object.freeze({
    frame(id,tick) { return current.frame(id,tick); },
    cell(id,tier='ansi16') { return current.resolve(id,tier).cell; },
    sprite(id,tier='ansi16') { return current.resolve(id,tier).sprite; },
    tilemap(id,tier) { return current.tilemap(id,tier); },
    tile(id,x,y) { return current.tile(id,x,y); },
    reload(next) { current = compile(next); },
  });
}

// Extract one sprite from an already decoded image, e.g. canvas ImageData.
// No filesystem, browser globals, network access or image codecs at runtime.
export function gameSpriteFromRGBA({width,height,pixels,glyph,fg,x=0,y=0,w=width-x,h=height-y}) {
  checkGlyph(glyph,true);
  check(integer(fg,15),'ANSI 16 foreground');
  check(integer(width,16384) && integer(height,16384) &&
    (pixels instanceof Uint8Array || pixels instanceof Uint8ClampedArray) &&
    pixels.length===4*width*height,'RGBA source');
  check(integer(x,width) && integer(y,height) && integer(w,8192) && integer(h,8192) &&
    w*h>0 && w*h<=524288 && x+w<=width && y+h<=height,'RGBA crop');
  const rows = [], palette = {}, keys = new Map();
  for (let j=y;j<y+h;j++) {
    let row = '';
    for (let i=x;i<x+w;i++) {
      const p = 4*(j*width+i);
      if (pixels[p+3]<128) { row+=' '; continue; }
      const c = pixels[p]<<16 | pixels[p+1]<<8 | pixels[p+2];
      if (!keys.has(c)) {
        check(keys.size<4096,'RGBA palette length');
        const key = String.fromCharCode(keys.size<94 ? keys.size+33 : 0xe000+keys.size-94);
        keys.set(c,key);
        palette[key] = c;
      }
      row += keys.get(c);
    }
    rows.push(row);
  }
  return {glyph,fg,rows,palette};
}

// Convert one finite, uncompressed Tiled JSON tile layer. GIDs are explicitly
// mapped by the author so external tilesets never require filesystem access.
export function gameMapFromTiled(layer,gids) {
  fields(layer,'Tiled layer');
  fields(gids,'Tiled sprite bindings');
  const {type,width:cols,height:rows,data} = layer;
  check(type==='tilelayer' && integer(cols,262144) && integer(rows,262144) &&
    cols*rows>0 && cols*rows<=262144 && Array.isArray(data) && data.length===cols*rows,
    'finite Tiled layer');
  const tiles = [], indices = new Map(), cells = [];
  for (const gid of data) {
    check(integer(gid,0x0fffffff),'Tiled GID or unsupported tile transform');
    if (gid===0) { cells.push(-1); continue; }
    check(Object.hasOwn(gids,gid) && typeof gids[gid]==='string','unbound Tiled GID');
    const name = gids[gid];
    if (!indices.has(name)) {
      check(tiles.length<256,'Tiled sprite count');
      indices.set(name,tiles.length);
      tiles.push(name);
    }
    cells.push(indices.get(name));
  }
  check(tiles.length>0,'empty Tiled layer');
  return {cols,rows,tiles,cells};
}
