import {createElement as h,runView,themes,Timeline} from '@lowtolerance/taf';
import {createCommands} from '@lowtolerance/taf/ui/commands';
import {CommandMenu,commandHints} from '@lowtolerance/taf/ui/command-menu';
import {createDocument} from '@lowtolerance/taf/ui/document';

const posts = [
  {id:'prints',title:'Print swap',text:'Bring a print to the library on Saturday. Leave one on the long table and take one home.'},
  {id:'orchard',title:'Apple harvest',text:'Picking starts at sunrise. Meet at the red gate. Extra baskets are waiting in the shed.'},
  {id:'workshop',title:'Radio workshop',text:'Two more hands needed to repair the club receiver. Drop in after six on Tuesday.'},
];
/** @type {import('@lowtolerance/taf').TimelineSpec} */
const reveal = {id:'change',tracks:[{target:'rule',transition:'wipe',durationMs:240}]};

/**
 * @param {import('@lowtolerance/taf/runtime').AppView} ui
 * @returns {Promise<number>} Index of the last post read.
 */
export default function reader(ui) {
  let index = 0, plain = false;
  /** @type {import('@lowtolerance/taf').ViewContext<number> & import('@lowtolerance/taf').MotionScope} */
  let view;
  const fits = () => ui.cols>=32 && ui.rows>=12;
  let article = createDocument([posts[index]]);
  const commands = createCommands([
    {id:'reader.next',label:'Next post',key:'n',enabled:fits,run(){
      index = (index+1)%posts.length;
      article = createDocument([posts[index]]);
    }},
    {id:'reader.plain',label:'Toggle text mode',key:'p',enabled:fits,run(){
      plain = !plain;
      view.motion.setMode(plain?'off':'full');
    }},
    {id:'reader.quit',label:'Quit',key:'q',run(){ view.exit(index); }},
  ],{signal:ui.signal});

  return runView(ui,ctx=>{
    view = ctx;
    if (!fits()) return h('text',{},'Resize to 32x12 or Q');
    const width = Math.min(ctx.cols,60);
    const {lines} = article.viewport({width,height:4,profile:{encoding:'utf8',width:'grapheme'}});
    const title = (index+1)+' / '+posts.length+'   '+posts[index].title;
    const body = lines.map(row=>row.text).join('\n');
    if (plain) return h('text',{},[title,body,'',...commandHints(commands)].join('\n'));
    return h('column',{w:width,h:12,center:true},
      h('status',{h:1},'Community board'),
      h('text',{h:1},title),
      h(Timeline,{spec:reveal,revision:index},
        h('text',{id:'rule',h:1,fg:6},'-'.repeat(width))),
      h('text',{h:4},body),
      h(CommandMenu,{commands,id:'actions',accessibleLabel:'Actions',h:3}),
      h('text',{h:1},'Arrows select, Enter opens'));
  },{
    pointer:true, theme:themes.contrast,
    async onKey({key},ctx) {
      if (key.name==='escape') return ctx.exit(index);
      await commands.dispatch(key);
    },
  });
}
