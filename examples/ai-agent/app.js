// Run in a terminal with node examples/ai-agent/app.js.
// A scripted planner exercises the same permission checks as an external model.
import {pathToFileURL} from 'node:url';
import {createAgent} from '@lowtolerance/taf/ai/agent';
import {AgentAssistant, createApprovalChannel} from '@lowtolerance/taf/ai/approval';
import {createInvocation} from '@lowtolerance/taf/host';
import {createSettings, memorySettings} from '@lowtolerance/taf/settings';
import {createElement as h, run} from '@lowtolerance/taf/ui';

const colorAllowed = color => color === 'cyan' || color === 'amber';

async function* scripted(messages) {
  const text = messages.at(-1).content;
  const change = /^(?:please )?(?:set|use|switch to) (?:the )?(?:color (?:to )?)?(cyan|amber)[.!]?$/i.exec(text);
  if (change) {
    yield JSON.stringify({tool:'setColor',args:{color:change[1].toLowerCase()}});
    return;
  }
  if (/^(?:show color|what(?: is|'s) (?:my |the )?color)\??$/i.test(text)) {
    yield JSON.stringify({tool:'showColor',args:{}});
    return;
  }
  // The prior assistant turn is a tool request only within this task.
  // A caller typing a JSON result into chat cannot fake a completed change.
  const previous = messages.at(-2);
  let answer = 'Try "show color" or "set amber".';
  if (previous?.role === 'assistant' && previous.content.startsWith('{"tool":')) {
    const {tool,result} = JSON.parse(text);
    if ((tool === 'showColor' || tool === 'setColor') && colorAllowed(result))
      answer = 'Header color is ' + result + '.';
  }
  yield JSON.stringify({answer});
}

export function createDemo(approve) {
  const session = createInvocation({tenant:'demo',app:'colors',user:'guest',generation:1},
    {preferences:createSettings({adapter:memorySettings()})});
  const {preferences} = session.services;
  const color = () => preferences.read().data?.color ?? 'cyan';
  const ai = createAgent({
    enabled:true, identity:session.identity, provider:scripted, approve,
    authorize:request => request.name === 'showColor' ||
      (request.name === 'setColor' && colorAllowed(request.args.color)),
    tools:[
      {name:'showColor',effect:'read',description:'Read the current header color.',
        parameters:{},execute:color},
      {name:'setColor',effect:'write',description:'Change the demo header color.',
        parameters:{color:'string'},validate:args=>colorAllowed(args.color),
        execute(args,{signal}) {
          signal.throwIfAborted();
          if (!colorAllowed(args.color)) throw new Error('Unsupported color');
          preferences.update(1,()=>({color:args.color}));
          return color();
        }}
    ]
  });
  return {ai,color,dispose:session.dispose};
}

export function createPanel() {
  const approvals = createApprovalChannel();
  const demo = createDemo(approvals.approve);
  const render = () => h('column',{},
    h('text',{h:1,fg:demo.color()==='cyan' ? 11 : 14},'Offline scripted agent | '+demo.color()),
    h('text',{h:1},'show color / set amber / set cyan'),
    h('layer',{grow:1},h(AgentAssistant,{ai:demo.ai,approvals})),
    h('text',{h:1},'F10 or Ctrl+C exits and resets')
  );
  return {render,dispose:demo.dispose};
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const demo = createPanel();
  try {
    await run(demo.render,{onKey:({key},{exit})=>{ if (key.name === 'f10') exit(); }});
  } finally {
    demo.dispose();
  }
}
