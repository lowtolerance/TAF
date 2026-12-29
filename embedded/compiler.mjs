// E10. Parse literal JSX without evaluating application code. Both backends
// consume the same validated widget tree and state transition definitions.
import ts from 'typescript';
import {buildApps} from './portable.mjs';
import {readFileSync,writeFileSync,existsSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';

export const panelSource=new URL('../examples/panel/app.jsx',import.meta.url);
const desktop=new URL('app.js',panelSource);
const native=new URL('esp32s3/main/pedal_program.h',import.meta.url);
const slots=['boost','echo','reverb'];
const schema={
  Heading:'title compact paused color', Status:'simulated a2 bypass stereo dry',
  Pedal:'slot label row level enabled', Readout:'row color paused',
  Help:'row color text compact paused', Controls:'up down left right enter escape bypass',
  Paused:'enter escape bypass',
};
const actions={
  previous:['focus','-1'],next:['focus','1'],decrease:['level','-1'],increase:['level','1'],
  toggle:['toggle'],pause:['pause'],resume:['resume'],reset:['reset'],bypass:['bypass'],
};
function parse(source) {
  const file=ts.createSourceFile('app.jsx',source,ts.ScriptTarget.Latest,true,ts.ScriptKind.JSX);
  function fail(node,message) {
    const {line,character}=file.getLineAndCharacterOfPosition(typeof node==='number'?node:node.getStart(file));
    throw SyntaxError('app.jsx:'+(line+1)+':'+(character+1)+' '+message);
  }
  const error=file.parseDiagnostics[0];
  if (error) fail(error.start,ts.flattenDiagnosticMessageText(error.messageText,' '));
  const statement=file.statements[0];
  if (file.statements.length!==1 || !ts.isExportAssignment(statement) || statement.isExportEquals)
    fail(0,'Expected one default JSX export');
  let tree=statement.expression;
  while (ts.isParenthesizedExpression(tree)) tree=tree.expression;
  if (!ts.isJsxElement(tree) || tree.openingElement.tagName.getText()!=='Pedalboard' ||
      tree.openingElement.attributes.properties.length || tree.openingElement.typeArguments)
    fail(tree,'Expected <Pedalboard> without props');
  const nodes=tree.children.filter(n=>!ts.isJsxText(n)||n.text.trim());
  const order=['Heading','Status','Pedal','Pedal','Pedal','Readout','Help','Controls','Paused'];
  if (nodes.length!==order.length) fail(tree,'Expected '+order.join(', '));
  const labels=new Set();
  let row=2;
  const items=nodes.map((node,i)=>{
    const tag=order[i];
    if (!ts.isJsxSelfClosingElement(node)||node.tagName.getText()!==tag||node.typeArguments)
      fail(node,'Expected <'+tag+' />');
    const fields=new Set(schema[tag].split(' ')), result={};
    for (const prop of node.attributes.properties) {
      if (!ts.isJsxAttribute(prop) || !fields.delete(prop.name.getText()))
        fail(prop,'Unknown or duplicate '+tag+' property');
      const name=prop.name.getText(), init=prop.initializer;
      const v=init && ts.isJsxExpression(init)?init.expression:init;
      if (!v) fail(prop,'Expected a literal');
      if (name==='enabled') {
        if (![ts.SyntaxKind.TrueKeyword,ts.SyntaxKind.FalseKeyword].includes(v.kind)) fail(v,'Expected boolean');
        result[name]=v.kind===ts.SyntaxKind.TrueKeyword;
      } else if (['row','level','color'].includes(name)) {
        const limit={row:14,level:5,color:255}[name];
        if (!ts.isNumericLiteral(v)||!Number.isInteger(+v.text)||+v.text>limit)
          fail(v,'Expected integer 0..'+limit);
        result[name]=+v.text;
      } else {
        if (!ts.isStringLiteral(v)||!/^[ -~]{1,40}$/.test(v.text)||!v.text.trim()||v.text.includes('??'))
          fail(v,'Expected printable text fitting the 40-column panel');
        const text=result[name]=v.text;
        if (name==='slot' && text!==slots[i-2]) fail(v,'Expected DSP slot '+slots[i-2]);
        if (name==='label') {
          if (text.length>7 || labels.has(text) || text==='pedal') fail(v,'Expected distinct label of at most 7 cells');
          labels.add(text);
        }
        if (tag==='Controls'||tag==='Paused') {
          const allowed=name==='bypass'?['bypass']:tag==='Paused'?
            (name==='enter'?['resume']:['reset']):name==='escape'?['pause']:
            name==='enter'?['toggle']:['previous','next','decrease','increase'];
          if (!allowed.includes(text)) fail(v,'Expected '+allowed.join(' or '));
        }
      }
    }
    if (fields.size) fail(node,'Missing '+[...fields].join(', '));
    if ('row' in result) {
      if (result.row<=row || result.row>13) fail(node,'Rows must increase within 3..13');
      row=result.row;
    }
    if (tag==='Controls'&&new Set(Object.values(result)).size!==7) fail(node,'Duplicate action');
    return result;
  });
  const [heading,status,...rest]=items;
  const [readout,help,active,paused]=rest.slice(3);
  return {heading,status,pedals:rest.slice(0,3),readout,help,active,paused};
}

// Lower each key into a concrete operation. Tab order is also provided by
// the desktop focus manager. Bypass is exposed only by the A2 adapter.
function lower(name,c) {
  const [kind,step]=actions[name];
  switch (kind) {
    case 'focus':return c?'return taf_navigate('+ (step==='1'?'TAF_DOWN':'TAF_UP')+', &p->focus, PEDAL_COUNT);':'return move('+step+');';
    case 'level':return c?'if (p->level[i] '+(step==='1'?'< 5':'> 0')+') { p->level[i] += '+step+'; return true; } return false;':
      'levels[i]=Math.max(0,Math.min(5,levels[i]+('+step+'))); return;';
    case 'toggle':return c?'p->enabled[i] = !p->enabled[i]; return true;':'enabled[i]=!enabled[i]; return;';
    case 'pause':return c?'p->paused = true; return true;':'paused=true; return;';
    case 'resume':return c?'p->paused = false; return true;':'paused=false; return;';
    case 'reset':return c?'*p = defaults; return true;':'reset(); return;';
    case 'bypass':return c?'p->paused = !p->paused; return true;':'paused=!paused; return;';
    default:throw Error('Unknown action');
  }
}
function dispatch(keys,c) {
  const lines=[];
  for (const [key,name] of Object.entries(keys)) {
    if (c && key==='bypass') lines.push('#ifdef CONFIG_TAF_A2');
    lines.push('    case '+(c?'TAF_'+key.toUpperCase():JSON.stringify(key))+': '+lower(name,c));
    if (c && key==='bypass') lines.push('#endif');
  }
  return lines.join('\n');
}
const quote=JSON.stringify;
function emitC({heading:h,status:s,pedals,readout:r,help:f,active,paused}) {
  const list=k=>pedals.map(p=>quote(p[k])).join(', ');
  return `#pragma once
static const char *const names[PEDAL_COUNT] = {${list('label')}};
static const pedalboard defaults = {.level={${list('level')}}, .enabled={${list('enabled')}}};

bool pedalboard_apply(pedalboard *p, uint8_t key) {
    unsigned i = p->focus;
    if (p->paused) {
        switch (key) {
${dispatch(paused,true)}
        default: return false;
        }
    }
    switch (key) {
${dispatch({...active,tab:'next',backtab:'previous'},true)}
    default: return false;
    }
}

void pedalboard_view(taf_canvas *screen, const void *state) {
    const pedalboard *p = state;
    taf_center(screen, 1, p->paused ? ${quote(h.paused)} : ${quote(h.title)}, ${h.color});
#if defined(CONFIG_TAF_I2S) && defined(CONFIG_TAF_A2)
    taf_center(screen, 2, p->paused ? ${quote(s.bypass)} : ${quote(s.a2)}, 11);
#elif defined(CONFIG_TAF_I2S)
    taf_center(screen, 2, p->paused ? ${quote(s.dry)} : ${quote(s.stereo)}, 11);
#else
    taf_center(screen, 2, ${quote(s.simulated)}, 8);
#endif
${pedals.map((p,i)=>'    draw_effect(screen, p, '+i+', '+p.row+', names['+i+']);').join('\n')}
    if (p->paused) taf_center(screen, ${r.row}, ${quote(r.paused)}, ${r.color});
    else draw_level(screen, p, names[p->focus], ${r.row}, ${r.color});
    taf_center(screen, ${f.row}, p->paused ? ${quote(f.paused)} : ${quote(f.text)}, ${f.color});
}
`;
}
export function compilePanel(source) {
  source=source.replaceAll('\r\n','\n');
  const ir=parse(source);
  const stamp='// Generated from examples/panel/app.jsx by npm run build:jsx. SHA256 '+
    createHash('sha256').update(source).digest('hex')+'\n';
  const {active,paused,...widgets}=ir;
  const js=readFileSync(new URL('./desktop.template',import.meta.url),'utf8').replaceAll('\r\n','\n');
  return {native:stamp+emitC(ir),desktop:stamp+js.replace('/*WIDGETS*/',()=>JSON.stringify(widgets,null,2))
    .replace('/*ACTIVE*/',()=>dispatch(active,false)).replace('/*PAUSED*/',()=>dispatch(paused,false))};
}
export function buildPanel(check=false) {
  const outputs=compilePanel(readFileSync(panelSource,'utf8'));
  for (const [url,content] of [[desktop,outputs.desktop],[native,outputs.native]]) {
    if (existsSync(url)&&readFileSync(url,'utf8').replaceAll('\r\n','\n')===content) continue;
    if (check) throw Error('Stale '+url.pathname+'. Run npm run build:jsx.');
    writeFileSync(url,content);
  }
}
export function buildEmbedded(check=false) {
  buildApps(check);
  buildPanel(check);
}
if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href)
  buildEmbedded(process.argv.includes('--check'));
