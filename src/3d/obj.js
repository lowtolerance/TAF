import {createScene} from './scene.js';

const number = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;
const subtract = (a,b) => a.map((x,i) => x-b[i]);
const dot = (a,b) => a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
function turn(a,b,c) {
  const [x,y,z]=subtract(b,a), [u,v,w]=subtract(c,a);
  return [y*w-z*v, z*u-x*w, x*v-y*u];
}

function validFace([a,b,c,d]) {
  const n=turn(a,b,c), area=Math.hypot(...n);
  if (!area) return false;
  if (!d) return true;
  // Allow rounding of exported coordinates. All corners must turn the same way.
  const extent=Math.max(Math.hypot(...subtract(c,a)),Math.hypot(...subtract(d,b)));
  return Math.abs(dot(n,subtract(d,a))) <= area*extent*1e-5 &&
    dot(n,turn(b,c,d))>0 && dot(n,turn(c,d,a))>0 && dot(n,turn(d,a,b))>0;
}

function checkMaterial(material) {
  if (typeof material==='number' && Number.isInteger(material) && material>=0 && material<=0xffffff) return;
  if (!material || typeof material!=='object' || Array.isArray(material)) throw TypeError('Invalid OBJ material');
}

// Only the supplied string and already loaded materials are consulted. No file resolution.
export function importOBJ(parent,source,{materials={},material=0xffffff,flipV=true}={}) {
  if (parent?.kind!=='group' || typeof parent.add!=='function') throw TypeError('Expected a 3D group');
  if (typeof source!=='string') throw TypeError('Expected OBJ text');
  if (source.length>1048576) throw RangeError('OBJ source exceeds 1048576 characters');
  if (!materials || typeof materials!=='object' || Array.isArray(materials) || typeof flipV!=='boolean')
    throw TypeError('Invalid OBJ options');
  checkMaterial(material);
  const lines=source.split(/\r\n?|\n/,65537);
  if (lines.length>65536) throw RangeError('Too many OBJ lines');
  // Build in isolation. The only mutation of the caller's scene is the final attach.
  const model=createScene().group();
  const arrays={v:[],vt:[],vn:[]};
  let active=material, line=0;
  function invalid(message) { throw SyntaxError('OBJ line '+line+' '+message); }
  function resolve(list,token) {
    if (!/^[+-]?\d+$/.test(token)) invalid('expected an integer index');
    const index=Number(token);
    const value=list[index<0 ? list.length+index : index-1];
    if (!value) invalid('index outside defined records');
    return value;
  }

  for (const raw of lines) {
    line++;
    if (raw.length>4096) throw RangeError('OBJ line exceeds 4096 characters');
    if (/[\x00-\x08\x0b-\x1f\x7f]/.test(raw)) invalid('control character');
    const text=raw.split('#',1)[0].trim();
    if (!text) continue;
    const [op,...fields]=text.split(/\s+/);
    if (op==='v' || op==='vt' || op==='vn') {
      const list=arrays[op];
      if (list.length>=16384) throw RangeError('Too many OBJ '+op+' records');
      if (fields.length!==(op==='vt' ? 2 : 3)) invalid('incorrect coordinate count');
      const vector=fields.map(token => {
        if (!number.test(token) || !(Math.abs(Number(token))<=1e6)) invalid('invalid coordinate');
        return Number(token);
      });
      if (op==='vt' && flipV) vector[1]=1-vector[1];
      if (op==='vn' && !Math.hypot(...vector)) invalid('zero normal');
      list.push(vector);
    } else if (op==='f') {
      if (model.children.length>=8192) throw RangeError('Too many OBJ faces');
      if (fields.length!==3 && fields.length!==4) invalid('expected a triangle or quad');
      const vertices=[], uv=[];
      let normals=0;
      for (const corner of fields) {
        const refs=corner.split('/');
        if (refs.length>3 || !refs.at(-1)) invalid('malformed face reference');
        vertices.push(resolve(arrays.v,refs[0]));
        if (refs[1]) uv.push(resolve(arrays.vt,refs[1]));
        if (refs[2]) { resolve(arrays.vn,refs[2]); normals++; }
      }
      if ((uv.length && uv.length!==fields.length) || (normals && normals!==fields.length))
        invalid('inconsistent face references');
      if (!validFace(vertices)) invalid('expected a nondegenerate triangle or convex planar quad');
      const method=fields.length===3 ? 'triangle' : 'quad';
      model[method](...vertices,active,uv.length ? uv : undefined);
    } else if (op==='usemtl') {
      if (!fields.length) invalid('missing material name');
      const name=fields.join(' ');
      active=Object.hasOwn(materials,name) ? materials[name] : material;
      checkMaterial(active);
    } else if (op==='s') {
      if (fields.length!==1 || !/^(?:off|on|\d+)$/.test(fields[0])) invalid('invalid smoothing group');
    } else if (op==='mtllib' || op==='o') {
      if (!fields.length) invalid('missing name');
    } else if (op!=='g') invalid('unsupported record');
  }
  if (!model.children.length) throw SyntaxError('OBJ requires at least one face');
  return parent.add(model);
}
