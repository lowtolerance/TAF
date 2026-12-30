import {packGameAssets, loadGameAssets} from '@lowtolerance/taf/game';

// One square per turn, whether the caller sees two columns or eight pixels.
const inlet = [
  '###############',
  '#    #     #  #',
  '#        #    #',
  '#   ##   #  # #',
  '# #       #   >',
  '# #  ##   ##  #',
  '#    #        #',
  '#      #    # #',
  '###############',
];
const sound = [
  '###############',
  '#      #      #',
  '# #  #      # #',
  '# ## #    #   #',
  '#    # ##  #  >',
  '# ###  # # ## #',
  '#      #      #',
  '#  ##    #    #',
  '###############',
];

function chart(lines) {
  return {cols:15,rows:9,tiles:['reef','dock'],cells:[...lines.join('')].map(c=>'#>'.indexOf(c))};
}
const palette = {w:0xfff7d8, y:0xffbe33, m:0xea5a54, r:0xa690bc, d:0x473e70,
  p:0x77548e, t:0x28d7b4, b:0x308896};
const sprites = {
  ripple:{glyph:'~',fg:6,variants:{truecolor:{fg:0x298aca}}},
  water:{glyph:'.',fg:4,variants:{truecolor:{fg:0x2d5688}}},
  ferry:{glyph:'@',fg:15,palette,variants:{truecolor:{fg:0xfff7d8}},rows:[
    '    m   ','   wm   ','  wwmw  ',' wwmwww ','    m   ','mmmmmmmm',' yyyyyy ','  bbbb  ',
  ]},
  star:{glyph:'*',fg:11,palette,variants:{indexed256:{fg:220},truecolor:{fg:0xffc643}},rows:[
    '   y    ','   wy   ','  ywwy  ','yywwwwyy','  ywwy  ','   wy   ','   y    ','        ',
  ]},
  reef:{glyph:'#',fg:7,palette,variants:{truecolor:{fg:0xa690bc}},rows:[
    '   rr   ','  rrrr  ',' rpprpr ','rrpppprr','pppppppp','pdpddppd','dddddddd','bbbbbbbb',
  ]},
  dock:{glyph:'>',fg:10,palette,variants:{truecolor:{fg:0x28d7b4}},rows:[
    ' t      ',' ttt    ','  tttt  ','   tttt ','   tttt ','  tttt  ',' ttt    ',' t      ',
  ]},
};
export const assets = loadGameAssets(packGameAssets({
  version:1, sprites, maps:{inlet:chart(inlet),sound:chart(sound)},
}));
