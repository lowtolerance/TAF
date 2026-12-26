import { readFileSync } from 'node:fs';
import { defineBank } from '@lowtolerance/taf-audio';

export const pads = [
  ['coin','Coin'],['laser','Laser'],['boom','Boom'],['jump','Jump'],['alert','Alert'],['door','Door'],['bell','Bell'],['fanfare','Fanfare'],
];
export const sounds = defineBank({
  road:{module:readFileSync(new URL('./mile-markers.xm',import.meta.url)),loop:true,fadeOut:.8,gain:1.3},
  rain:{synth:{wave:'noise',freq:9000,hold:6,decay:.01,attack:.01,lowpass:2600,highpass:300,level:.5},loop:true,channel:'ambience',fadeIn:1.5,fadeOut:1.5,gain:.35},
  coin:{synth:{wave:'square',duty:.25,play:'T220 L32 MS O5 B L8 >E',decay:.35,level:.6}},
  laser:{synth:{wave:'saw',freq:2400,to:120,hold:.02,decay:.28,lowpass:7000,lowpassTo:500,level:.7},echo:.25},
  boom:{synth:{layers:[{wave:'noise',freq:1400,to:40,hold:.05,decay:1.1,lowpass:3800,lowpassTo:120,drive:.5},{wave:'sine',freq:130,to:32,hold:.05,decay:.7}]},room:.35,duck:.35,priority:2},
  jump:{synth:{wave:'square',duty:.5,freq:180,to:720,hold:.05,decay:.16,lowpass:5000,level:.6}},
  alert:{synth:{wave:'square',duty:.4,play:'T180 L16 O5 A E A E',decay:.06,crush:3,level:.55},duck:.5,priority:3},
  door:{synth:{layers:[{wave:'saw',freq:70,to:105,hold:.35,decay:.1,vibrato:.6,vibratoRate:17,lowpass:900,drive:.4},{wave:'noise',freq:500,delay:.42,hold:.01,decay:.16,lowpass:1500}]},room:.25},
  bell:{synth:{wave:'fm',freq:660,ratio:3.5,index:4,hold:.01,decay:2.2,level:.7},room:.3},
  fanfare:{synth:{layers:[{wave:'square',duty:.25,play:'T150 O4 L16 CEG >C8. <G L4 >C',decay:.25},{wave:'triangle',play:'T150 O3 L16 C8. G8. E L4 C',decay:.25}],},room:.15,duck:.5},
});
