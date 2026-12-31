import {interfaceTheme,createElement as h,runView,themes,Timeline} from '@lowtolerance/taf';
import {createLocale} from '@lowtolerance/taf/locale';
import {createCommands} from '@lowtolerance/taf/ui/commands';
import {CommandMenu,commandHints} from '@lowtolerance/taf/ui/command-menu';
import {createDocument} from '@lowtolerance/taf/ui/document';
import en from './locales/en.json' with {type:'json'};
import es from './locales/es.json' with {type:'json'};

/** @type {import('@lowtolerance/taf').TimelineSpec} */
const reveal = {id:'change',tracks:[{target:'rule',transition:'wipe',durationMs:240}]};

/**
 * @param {import('@lowtolerance/taf/runtime').AppView<{locale?:string,plain?:boolean}>} ui
 * @returns {Promise<number>} Index of the last post read.
 */
export default function reader(ui) {
  const {text} = createLocale({locale:ui.services.locale,catalogs:{en,es}});
  const language = text('reader.language');
  const posts = ['prints','orchard','workshop'].map(id=>({
    id,title:text('reader.'+id+'.title'),text:text('reader.'+id+'.text'),
  }));
  const forced = ui.capabilities?.plain === true;
  let index = 0, plain = forced || ui.services.plain === true;
  /** @type {import('@lowtolerance/taf').ViewContext<number> & import('@lowtolerance/taf').MotionScope} */
  let view;
  const fits = () => ui.cols>=32 && ui.rows>=12;
  let article = createDocument([posts[index]]);
  const commands = createCommands([
    {id:'reader.next',label:text('reader.next'),key:'n',enabled:fits,run(){
      index = (index+1)%posts.length;
      article = createDocument([posts[index]]);
    }},
    {id:'reader.plain',label:text('reader.plain'),key:'p',enabled:()=>!forced && fits(),run(){
      plain = !plain;
      view.motion.setMode(plain?'off':'full');
    }},
    {id:'reader.quit',label:text('reader.quit'),key:'q',run(){ view.exit(index); }},
  ],{signal:ui.signal});

  return runView(ui,ctx=>{
    view = ctx;
    if (!fits()) return h('text',{language},text('reader.resize'));
    const width = Math.min(ctx.cols,60);
    const {lines} = article.viewport({width,height:4,profile:{encoding:ctx.encoding,width:'grapheme'}});
    const title = text('reader.position',{index:String(index+1),total:String(posts.length),title:posts[index].title});
    const body = lines.map(row=>row.text).join('\n');
    if (plain) return h('column',{language},
      h('status',{h:1,...themes.contrast.base},title),
      h('text',{accessibleLabel:[posts[index].text,...commandHints(commands)].join(' ')},
        [body,'',...commandHints(commands)].join('\n')));
    return h('column',{theme:interfaceTheme(ui.capabilities,'contrast'),w:width,h:12,center:true,language},
      h('status',{h:1,accessibleDescription:title},text('reader.title')),
      h('text',{h:1},title),
      h(Timeline,{spec:reveal,revision:index},
        h('text',{id:'rule',h:1,fg:6,decorative:true},'-'.repeat(width))),
      h('text',{h:4,accessibleLabel:posts[index].text},body),
      h(CommandMenu,{commands,id:'actions',accessibleLabel:text('reader.actions'),
        accessibleDescription:text('reader.hints'),h:3}),
      h('text',{h:1},text('reader.navigation')));
  },{
    pointer:true, theme:themes.contrast, motion:{mode:plain?'off':'full'},
    async onKey({key},ctx) {
      if (key.name==='escape') return ctx.exit(index);
      await commands.dispatch(key);
    },
  });
}
