import {createElement as h,runView,themes,Timeline} from '@lowtolerance/taf';
import {createCommands} from '@lowtolerance/taf/ui/commands';
import {CommandMenu,commandHints} from '@lowtolerance/taf/ui/command-menu';
import {createDocument} from '@lowtolerance/taf/ui/document';

const posts = [
  {id:'prints',title:'Print swap',text:'Bring a print to the library on Saturday. Leave one on the long table and take one home.'},
  {id:'orchard',title:'Apple harvest',text:'Picking starts at sunrise. Meet at the red gate. Extra baskets are waiting in the shed.'},
  {id:'workshop',title:'Radio workshop',text:'Two more hands needed to repair the club receiver. Drop in after six on Tuesday.'},
];
const reveal = {id:'change',tracks:[{target:'rule',transition:'wipe',durationMs:240}]};

export default function reader(ui) {
  let index = 0, plain = false, view;
  let article = createDocument([posts[index]]);
  const commands = createCommands([
    {id:'reader.next',label:'Next post',key:'n',run(){
      index = (index+1)%posts.length;
      article = createDocument([posts[index]]);
    }},
    {id:'reader.plain',label:'Toggle text mode',key:'p',run(){
      plain = !plain;
      view.motion.setMode(plain?'off':'full');
    }},
    {id:'reader.quit',label:'Quit',key:'q',run(){ view.exit(index); }},
  ],{signal:ui.signal});

  return runView(ui,ctx=>{
    view = ctx;
    const width = Math.min(ctx.cols,60);
    if (width<32 || ctx.rows<12) return h('text',{},'Resize to 32x12 or Q');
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
    theme:themes.contrast,
    async onKey({key},ctx) {
      if (key.name==='escape') return ctx.exit(index);
      if (ctx.cols<32 || ctx.rows<12) {
        if (key.ch?.toLowerCase()==='q') ctx.exit(index);
        return;
      }
      await commands.dispatch(key);
    },
  });
}
