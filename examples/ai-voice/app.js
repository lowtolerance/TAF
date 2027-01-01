// Channel 8. No audio device or inference service is used by default.
import {pathToFileURL} from 'node:url';
import {createInvocation} from '@lowtolerance/taf/host';
import {createVoice} from '@lowtolerance/taf/ai/voice';
import {VoiceAssistant} from '@lowtolerance/taf/ai/voice-ui';
import {createElement as h,run} from '@lowtolerance/taf/ui';

export function harbor(messages) {
  const question = messages.at(-1).content.toLowerCase();
  const sawLight = messages.some(m=>m.role==='assistant' && m.content.startsWith('Two flashes!'));
  if (/weather|wind|storm|fog/.test(question))
    return 'Fog down to the water. We can hear the bell, but we lost the light.';
  if (/where|position|location/.test(question))
    return sawLight ? 'Inside the breakwater. I can see the old fish market.' :
      'Just east of the reef. Can you flash the harbor lamp twice?';
  if (/flash|blink|signal/.test(question))
    return 'Two flashes! I see you now. Should we follow the beacon?';
  if (/yes|beacon|home|dock/.test(question))
    return sawLight ? 'All lines fast. Six passengers ashore. Keep a light on for us tomorrow.' :
      'No light out here. Try two flashes from the harbor lamp.';
  return 'Night ferry here. Ask for our position or a weather report.';
}

export function createDemo({bindings,mode='KEYBOARD',ai}={}) {
  const session = createInvocation({tenant:'demo',app:'channel8',user:'keeper',generation:1});
  const voice = createVoice({...bindings,identity:session.identity,enabled:!!bindings});
  function render() {
    return h('column',{},
      h('text',{h:1,fg:15,bg:4},' CHANNEL 8   /   '+mode),
      h('text',{h:1,fg:14},' Last Light    ~~~    Night ferry'),
      h('text',{h:1,fg:7},' Ask for weather or position.'),
      h('layer',{grow:1},h(VoiceAssistant,{voice,ai,reply:harbor,speaker:'Iva'})),
      h('text',{h:1,fg:15,bg:4},' '+(ai?.available?'OLLAMA':'OFFLINE STORY')+'   /   F10 Exit'));
  }
  return {render,dispose:session.dispose};
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  let ai,bindings,mode;
  if (args.includes('--ollama')) {
    const model = args[args.indexOf('--ollama')+1];
    if (!model || model.startsWith('--')) throw Error('Supply an installed model after --ollama');
    const {createAI} = await import('@lowtolerance/taf/ai');
    const {ollama} = await import('@lowtolerance/taf/ai/local');
    const generate = ollama({model});
    ai = createAI({enabled:true,provider:(messages,opts)=>generate([
      {role:'system',content:'You are Iva, skipper of the night ferry in a fictional radio play. Fog hides the harbor. Ask for two flashes from the lamp. Keep replies under 25 words.'},
      ...messages
    ],opts)});
  }
  if (args.includes('--scripted')) {
    const phrases = ['weather report','where are you','two flashes','follow the beacon'];
    let index = 0;
    bindings = {recognize:async()=>phrases[index++%phrases.length]};
    mode = 'SCRIPTED MIC';
  } else if (args.includes('--desktop')) {
    if (process.platform==='win32') {
      const {windowsVoice} = await import('@lowtolerance/taf/ai/voice-windows');
      bindings = windowsVoice();
      mode = 'WINDOWS';
    } else if (process.platform==='linux') {
      const {linuxVoice} = await import('@lowtolerance/taf/ai/voice-linux');
      bindings = linuxVoice();
      mode = 'LINUX 5s MIC';
    }
  }
  const demo = createDemo({bindings,mode,ai});
  try {
    await run(demo.render,{onKey:({key},{exit})=>{ if (key.name==='f10') exit(); }});
  } finally {
    demo.dispose();
  }
}
