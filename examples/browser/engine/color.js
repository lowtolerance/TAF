// CSS colors as [r,g,b,a], 0-255 with alpha 0-1.
const NAMES = {};
for (const entry of 'aliceblue:f0f8ff antiquewhite:faebd7 aqua:00ffff aquamarine:7fffd4 azure:f0ffff beige:f5f5dc bisque:ffe4c4 black:000000 blanchedalmond:ffebcd blue:0000ff blueviolet:8a2be2 brown:a52a2a burlywood:deb887 cadetblue:5f9ea0 chartreuse:7fff00 chocolate:d2691e coral:ff7f50 cornflowerblue:6495ed cornsilk:fff8dc crimson:dc143c cyan:00ffff darkblue:00008b darkcyan:008b8b darkgoldenrod:b8860b darkgray:a9a9a9 darkgreen:006400 darkgrey:a9a9a9 darkkhaki:bdb76b darkmagenta:8b008b darkolivegreen:556b2f darkorange:ff8c00 darkorchid:9932cc darkred:8b0000 darksalmon:e9967a darkseagreen:8fbc8f darkslateblue:483d8b darkslategray:2f4f4f darkslategrey:2f4f4f darkturquoise:00ced1 darkviolet:9400d3 deeppink:ff1493 deepskyblue:00bfff dimgray:696969 dimgrey:696969 dodgerblue:1e90ff firebrick:b22222 floralwhite:fffaf0 forestgreen:228b22 fuchsia:ff00ff gainsboro:dcdcdc ghostwhite:f8f8ff gold:ffd700 goldenrod:daa520 gray:808080 green:008000 greenyellow:adff2f grey:808080 honeydew:f0fff0 hotpink:ff69b4 indianred:cd5c5c indigo:4b0082 ivory:fffff0 khaki:f0e68c lavender:e6e6fa lavenderblush:fff0f5 lawngreen:7cfc00 lemonchiffon:fffacd lightblue:add8e6 lightcoral:f08080 lightcyan:e0ffff lightgoldenrodyellow:fafad2 lightgray:d3d3d3 lightgreen:90ee90 lightgrey:d3d3d3 lightpink:ffb6c1 lightsalmon:ffa07a lightseagreen:20b2aa lightskyblue:87cefa lightslategray:778899 lightslategrey:778899 lightsteelblue:b0c4de lightyellow:ffffe0 lime:00ff00 limegreen:32cd32 linen:faf0e6 magenta:ff00ff maroon:800000 mediumaquamarine:66cdaa mediumblue:0000cd mediumorchid:ba55d3 mediumpurple:9370db mediumseagreen:3cb371 mediumslateblue:7b68ee mediumspringgreen:00fa9a mediumturquoise:48d1cc mediumvioletred:c71585 midnightblue:191970 mintcream:f5fffa mistyrose:ffe4e1 moccasin:ffe4b5 navajowhite:ffdead navy:000080 oldlace:fdf5e6 olive:808000 olivedrab:6b8e23 orange:ffa500 orangered:ff4500 orchid:da70d6 palegoldenrod:eee8aa palegreen:98fb98 paleturquoise:afeeee palevioletred:db7093 papayawhip:ffefd5 peachpuff:ffdab9 peru:cd853f pink:ffc0cb plum:dda0dd powderblue:b0e0e6 purple:800080 rebeccapurple:663399 red:ff0000 rosybrown:bc8f8f royalblue:4169e1 saddlebrown:8b4513 salmon:fa8072 sandybrown:f4a460 seagreen:2e8b57 seashell:fff5ee sienna:a0522d silver:c0c0c0 skyblue:87ceeb slateblue:6a5acd slategray:708090 slategrey:708090 snow:fffafa springgreen:00ff7f steelblue:4682b4 tan:d2b48c teal:008080 thistle:d8bfd8 tomato:ff6347 turquoise:40e0d0 violet:ee82ee wheat:f5deb3 white:ffffff whitesmoke:f5f5f5 yellow:ffff00 yellowgreen:9acd32 canvas:ffffff canvastext:000000 linktext:0000ee buttonface:e0e0e0 buttontext:000000 field:ffffff fieldtext:000000'.split(' ')) {
  const [name,hex] = entry.split(':');
  NAMES[name] = [parseInt(hex.slice(0,2),16),parseInt(hex.slice(2,4),16),parseInt(hex.slice(4),16),1];
}
const byte = n=>Math.max(0,Math.min(255,Math.round(n)));
const unit = n=>Math.max(0,Math.min(1,n));

function hsl(h,s,l,a) {
  const f = n=>{ const k = (n+h/30)%12; return l-s*Math.min(l,1-l)*Math.max(-1,Math.min(k-3,9-k,1)); };
  return [byte(f(0)*255),byte(f(8)*255),byte(f(4)*255),a];
}
function oklab(L,a,b,alpha) {
  const l = (L+.3963377774*a+.2158037573*b)**3, m = (L-.1055613458*a-.0638541728*b)**3, s = (L-.0894841775*a-1.291485548*b)**3;
  const gamma = v=>255*(v <= .0031308 ? 12.92*v : 1.055*Math.max(0,v)**(1/2.4)-.055);
  return [byte(gamma(4.0767416621*l-3.3077115913*m+.2309699292*s)),byte(gamma(-1.2684380046*l+2.6097574011*m-.3413193965*s)),
    byte(gamma(-.0041960863*l-.7034186147*m+1.707614701*s)),alpha];
}

/** Returns undefined for anything that is not a color. 'current' stands for currentcolor. */
export function parseColor(value) {
  if (value.length > 300) return;
  const s = value.trim().toLowerCase();
  if (Object.hasOwn(NAMES,s)) return NAMES[s];
  if (s === 'transparent') return [0,0,0,0];
  if (s === 'currentcolor') return 'current';
  if (s[0] === '#') {
    const h = s.slice(1);
    if (!/^[0-9a-f]+$/.test(h)) return;
    if (h.length === 3 || h.length === 4) {
      const p = [...h].map(c=>parseInt(c+c,16));
      return [p[0],p[1],p[2],h.length === 4 ? p[3]/255 : 1];
    }
    if (h.length === 6 || h.length === 8)
      return [0,2,4].map(i=>parseInt(h.slice(i,i+2),16)).concat(h.length === 8 ? parseInt(h.slice(6),16)/255 : 1);
    return;
  }
  const m = /^(rgba?|hsla?|oklch|oklab|light-dark)\((.*)\)$/s.exec(s);
  if (!m) return;
  if (m[1] === 'light-dark') {
    let depth = 0;
    for (let i = 0; i < m[2].length; i++) {
      if (m[2][i] === '(') depth++;
      else if (m[2][i] === ')') depth--;
      else if (m[2][i] === ',' && !depth) return parseColor(m[2].slice(0,i));
    }
    return;
  }
  const parts = m[2].split(/[\s,/]+/).filter(Boolean);
  if (parts.length < 3 || parts.length > 4) return;
  const number = (p,scale)=>p === 'none' ? 0 : p.endsWith('%') ? parseFloat(p)/100*scale : parseFloat(p);
  const alpha = parts[3] === undefined ? 1 : unit(number(parts[3],1));
  let out;
  if (m[1].startsWith('rgb')) out = [...parts.slice(0,3).map(p=>byte(number(p,255))),alpha];
  else {
    const turn = p=>{ const n = parseFloat(p); return ((p.endsWith('turn') ? n*360 : p.endsWith('grad') ? n*.9 : p.endsWith('rad') ? n*180/Math.PI : n)%360+360)%360; };
    if (m[1].startsWith('hsl')) out = hsl(turn(parts[0]),unit(parseFloat(parts[1])/100),unit(parseFloat(parts[2])/100),alpha);
    else if (m[1] === 'oklab') out = oklab(unit(number(parts[0],1)),number(parts[1],.4),number(parts[2],.4),alpha);
    else {
      const c = number(parts[1],.4), h = turn(parts[2])*Math.PI/180;
      out = oklab(unit(number(parts[0],1)),c*Math.cos(h),c*Math.sin(h),alpha);
    }
  }
  return out.some(Number.isNaN) ? undefined : out;
}

/** The old bgcolor="" and color="" attributes accept hex without the hash. */
export const legacyColor = value=>parseColor(value) ?? parseColor('#'+value.trim());

export function blend(top,under) {
  const a = top[3];
  return a >= 1 ? top : [0,1,2].map(i=>byte(top[i]*a+under[i]*(1-a))).concat(1);
}
const linear = v=>{ v /= 255; return v <= .04045 ? v/12.92 : ((v+.055)/1.055)**2.4; };
export const luminance = ([r,g,b])=>.2126*linear(r)+.7152*linear(g)+.0722*linear(b);
export function contrast(a,b) {
  const x = luminance(a), y = luminance(b);
  return (Math.max(x,y)+.05)/(Math.min(x,y)+.05);
}
/** Keep text readable when a page relied on something a terminal cannot show. */
export function readable(fg,bg,minimum = 2.6) {
  if (contrast(fg,bg) >= minimum) return fg;
  const target = luminance(bg) > .18 ? 0 : 255;
  for (let t = .25; t < 1; t += .25) {
    const mixed = [0,1,2].map(i=>byte(fg[i]+(target-fg[i])*t));
    if (contrast(mixed,bg) >= minimum) return [...mixed,1];
  }
  return [target,target,target,1];
}
export const pack = ([r,g,b])=>0x1000000|(r<<16)|(g<<8)|b;
