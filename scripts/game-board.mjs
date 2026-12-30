import {ansiPalette} from '../src/dev/web/painter.js';
import {blockRects} from '../src/dev/web/responsive.js';

// Encode each actual ANSI board at build time. Text-only viewers can keep
// the controls live without running a single line of the game bundle.
export function board({ch,cols,rows,fg,bg},id) {
  const paper=new Map(),ink=new Map(),patterns=new Map(),letters=[];
  function rectangle(layer,color,x,y,w,h) {
    let runs=layer.get(color);
    if (!runs) layer.set(color,runs=[]);
    const last=runs.at(-1);
    if (last && last[0]+last[2]===x && last[1]===y && last[3]===h) last[2]+=w;
    else runs.push([x,y,w,h]);
  }
  function paths(layer) {
    return [...layer].map(([color,runs])=>'<path fill="'+color+'" d="'+
      runs.map(([x,y,w,h])=>'M'+x+' '+y+'h'+w+'v'+h+'h-'+w+'Z').join('')+'"/>').join('');
  }
  for (let i=0;i<ch.length;i++) {
    const glyph=ch[i],x=i%cols*8,y=Math.floor(i/cols)*16;
    const color=ansiPalette[fg[i]]??ansiPalette[7],base=ansiPalette[bg[i]]??ansiPalette[0];
    if (base!==ansiPalette[0] && glyph!=='█') rectangle(paper,base,x,y,8,16);
    if (glyph===' ' || !glyph) continue;
    const blocks=blockRects(glyph,x,y,8,16);
    if (blocks) {
      for (const rect of blocks) rectangle(ink,color,...rect);
    } else if ('░▒▓'.includes(glyph)) {
      const name='d'+id+'-'+fg[i]+'-'+'░▒▓'.indexOf(glyph);
      const path=glyph==='░'?'M0 0h1v1H0zM2 1h1v1H2z':glyph==='▒'?
        'M0 0h1v1H0zM1 1h1v1H1z':'M1 0h3v1H1zM0 1h2v1H0zM3 1h1v1H3z';
      patterns.set(name,'<pattern id="'+name+'" width="'+(glyph==='▒'?2:4)+
        '" height="2" patternUnits="userSpaceOnUse"><path fill="'+color+'" d="'+path+'"/></pattern>');
      rectangle(ink,'url(#'+name+')',x,y,8,16);
    } else {
      letters.push('<text x="'+(x+4)+'" y="'+(y+13)+'" fill="'+color+'">&#'+glyph.codePointAt(0)+';</text>');
    }
  }
  return '<svg role="img" aria-label="ANSI 16 game board" viewBox="0 0 '+cols*8+' '+rows*16+
    '" xmlns="http://www.w3.org/2000/svg"><defs>'+[...patterns.values()].join('')+
    '</defs><g shape-rendering="crispEdges"><rect width="100%" height="100%" fill="'+ansiPalette[0]+'"/>'+
    paths(paper)+paths(ink)+'</g><g text-anchor="middle" font-size="13" font-family="monospace">'+letters.join('')+'</g></svg>';
}
