// Lower a bounded JSX component to desktop TAF and native C. Never evaluate
// source or inject identifiers into generated code. State lives in typed slots.
import ts from 'typescript';
import {createHash} from 'node:crypto';
import {existsSync,readFileSync,readdirSync,writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';

export const appDir=new URL('../examples/portable/',import.meta.url);
const header=new URL('esp32s3/main/portable_apps.h',import.meta.url);
const q=JSON.stringify;
const normalize=s=>s.replaceAll('\r\n','\n');
const digest=s=>createHash('sha256').update(normalize(s)).digest('hex');
function unwrap(n) {
  while (n && ts.isParenthesizedExpression(n)) n=n.expression;
  return n;
}

function parse(source,name) {
  if (source.length>32768) throw SyntaxError(name+':1:1 Source exceeds 32 KiB');
  const file=ts.createSourceFile(name,source,ts.ScriptTarget.Latest,true,ts.ScriptKind.JSX);
  function fail(n,why) {
    const pos=typeof n==='number'?n:n?.getStart(file)??0;
    const at=file.getLineAndCharacterOfPosition(pos);
    throw SyntaxError(name+':'+(at.line+1)+':'+(at.character+1)+' '+why);
  }
  const error=file.parseDiagnostics[0];
  if (error) fail(error.start,ts.flattenDiagnosticMessageText(error.messageText,' '));
  const fn=file.statements[0];
  if (file.statements.length!==1 || !ts.isFunctionDeclaration(fn) || !fn.body || !fn.name ||
      fn.parameters.length || fn.asteriskToken || fn.modifiers?.map(m=>m.getText()).join(' ')!=='export default')
    fail(0,'Expected one default component function without arguments');
  const slots=new Map(),widgets=[],buttons=[],ids=new Set(),occupied=new Set();
  function integer(n,min,max) {
    if (!n || !ts.isNumericLiteral(n)||!Number.isInteger(+n.text)||+n.text<min||+n.text>max)
      fail(n,'Expected integer '+min+'..'+max);
    return +n.text;
  }
  function string(n,text,max=40) {
    if (typeof text!=='string'||!/^[ -~]*$/.test(text)||text.length>max||text.includes('??'))
      fail(n,'Expected printable ASCII fitting '+max+' cells');
    return text;
  }
  const body=fn.body.statements;
  for (const stmt of body.slice(0,-1)) {
    if (!ts.isVariableStatement(stmt)||!(stmt.declarationList.flags & ts.NodeFlags.Let))
      fail(stmt,'Only local let state before return is supported');
    for (const d of stmt.declarationList.declarations) {
      const k=d.name.getText(),v=d.initializer;
      if (!ts.isIdentifier(d.name)||slots.has(k)||slots.size>=16||!v)
        fail(d,'Expected a unique initialized state variable (limit 16)');
      const flag=[ts.SyntaxKind.TrueKeyword,ts.SyntaxKind.FalseKeyword].includes(v.kind);
      slots.set(k,{i:slots.size,type:flag?'bool':'int',value:flag?v.kind===ts.SyntaxKind.TrueKeyword:integer(v,0,9999)});
    }
  }
  function slot(n) {
    if (!n || !ts.isIdentifier(n)||!slots.has(n.getText())) fail(n,'Unknown local state');
    return slots.get(n.getText());
  }
  const val=(type,js,c=js,size=type==='int'?4:1)=>({type,js,c,size});
  function expr(node,depth=0) {
    const n=unwrap(node);
    if (!n||depth>12) fail(n,'Expected a bounded expression');
    const sub=x=>expr(x,depth+1);
    if (ts.isIdentifier(n)) {
      const s=slot(n);
      return val(s.type,'s['+s.i+']','s->v['+s.i+']');
    }
    if (ts.isNumericLiteral(n)) return val('int',String(integer(n,0,9999)));
    if (n.kind===ts.SyntaxKind.TrueKeyword||n.kind===ts.SyntaxKind.FalseKeyword) return val('bool',n.getText());
    if (ts.isStringLiteral(n)||ts.isNoSubstitutionTemplateLiteral(n)) {
      const str=string(n,n.text);
      return val('text',q(str),q(str),str.length);
    }
    if (ts.isPrefixUnaryExpression(n)&&n.operator===ts.SyntaxKind.ExclamationToken) {
      const a=sub(n.operand);
      if (a.type!=='bool') fail(n,'Expected boolean operand');
      return val('bool','(!'+a.js+')','(!'+a.c+')');
    }
    if (ts.isConditionalExpression(n)) {
      const t=sub(n.condition),a=sub(n.whenTrue),b=sub(n.whenFalse);
      if (t.type!=='bool'||a.type!==b.type) fail(n,'Conditional needs boolean and matching branches');
      const format=k=>'('+t[k]+' ? '+a[k]+' : '+b[k]+')';
      return val(a.type,format('js'),format('c'),Math.max(a.size,b.size));
    }
    if (ts.isBinaryExpression(n)) {
      const a=sub(n.left),b=sub(n.right),op=n.operatorToken.getText();
      if (a.type==='text'||b.type==='text') fail(n,'Use a template for text');
      if (op==='+'||op==='-') {
        return val('int','bound(Number('+a.js+') '+op+' Number('+b.js+'))',
          'portable_bound('+a.c+' '+op+' '+b.c+')');
      }
      if (!['===','!==','>','<','>=','<=','&&','||'].includes(op)||a.type!==b.type||
          (['&&','||'].includes(op)&&a.type!=='bool')) fail(n,'Unsupported operator or incompatible types');
      return val('bool','('+a.js+' '+op+' '+b.js+')','('+a.c+' '+op.replace('===','==').replace('!==','!=')+' '+b.c+')');
    }
    fail(n,'Unsupported expression');
  }
  function handler(n) {
    if (!n || !ts.isArrowFunction(n)||n.parameters.length||n.modifiers) fail(n,'Expected () => assignment');
    const steps=ts.isBlock(n.body)?n.body.statements.map(x=>ts.isExpressionStatement(x)?x.expression:null):[n.body];
    if (!steps.length||steps.length>16) fail(n,'Expected 1..16 assignments');
    return steps.map(step=>{
      const a=unwrap(step);
      if (!a||!ts.isBinaryExpression(a)||a.operatorToken.kind!==ts.SyntaxKind.EqualsToken)
        fail(a??n,'Only direct state assignments are supported');
      const dest=slot(a.left),v=expr(a.right);
      if (v.type!==dest.type) fail(a,'Assignment changes state type');
      return {js:'s['+dest.i+'] = '+v.js+';',c:'s->v['+dest.i+'] = '+v.c+';'};
    });
  }
  function content(n,children,max) {
    if (children.length!==1) fail(n,'Expected one label or template');
    const ch=children[0],parts=[];
    const literal=(v,t)=>{ string(v,t); parts.push(val('text',q(t),q(t),t.length)); };
    if (ts.isJsxText(ch)) literal(ch,ch.text.trim());
    else if (ts.isJsxExpression(ch)&&ch.expression) {
      const e=ch.expression;
      if (ts.isTemplateExpression(e)) {
        literal(e.head,e.head.text);
        for (const seg of e.templateSpans) {
          parts.push(expr(seg.expression));
          literal(seg.literal,seg.literal.text);
        }
      } else parts.push(expr(e));
    } else fail(ch,'Expected text content');
    if (parts.some(p=>p.type==='bool')||parts.length>13||parts.reduce((sum,p)=>sum+p.size,0)>max)
      fail(n,'Label must fit '+max+' cells with up to six text or integer substitutions');
    return parts;
  }
  let title;
  function visit(node,area,depth) {
    const n=unwrap(node);
    if (!n||depth>6||!(ts.isJsxElement(n)||ts.isJsxSelfClosingElement(n))) fail(n,'Expected JSX element (depth limit 6)');
    const el=n.openingElement??n,tag=el.tagName.getText();
    const props={layer:'x y w h',text:'x y w fg bg align',button:'id y fg bg onActivate onLeft onRight',meter:'x y w fg bg value max'};
    if (!Object.hasOwn(props,tag)||el.typeArguments||(!depth&&tag!=='layer')) fail(n,'Unsupported portable element');
    const allowed=new Set((depth?props[tag]:'title').split(' ')),p=Object.create(null);
    for (const a of el.attributes.properties) {
      if (!ts.isJsxAttribute(a)||!allowed.delete(a.name.getText())) fail(a,'Unknown or duplicate prop');
      const v=a.initializer;
      if (!v || (ts.isJsxExpression(v)&&!v.expression)) fail(a,'Missing prop value');
      p[a.name.getText()]=ts.isJsxExpression(v)?v.expression:v;
    }
    const str=(k,max)=>string(p[k]??n,p[k]&&ts.isStringLiteral(p[k])?p[k].text:null,max);
    const num=(k,fallback,min,max)=>p[k]?integer(p[k],min,max):fallback;
    const x=num('x',0,0,area.w-1),y=num('y',0,0,area.h-1);
    const w=num('w',area.w-x,1,area.w-x),h=num('h',area.h-y,1,area.h-y);
    const box={x:x+area.x,y:y+area.y,w,h};
    const children=(n.children??[]).filter(child=>!ts.isJsxText(child)||child.text.trim());
    if (tag==='layer') {
      if (!depth) {
        title=str('title',28);
        if (!title.trim()) fail(n,'Missing launcher title');
      }
      for (const child of children) visit(child,box,depth+1);
      return;
    }
    if (widgets.length>=32) fail(n,'Too many widgets');
    for (let i=0;i<w;i++) {
      const cell=box.y*40+box.x+i;
      if (occupied.has(cell)) fail(n,'Overlapping widget');
      occupied.add(cell);
    }
    const widget={tag,...box,fg:num('fg',7,0,15),bg:num('bg',0,0,15)};
    if (tag==='meter') {
      if (children.length||!p.value||!p.max) fail(n,'Meter needs value and max');
      widget.max=integer(p.max,1,9999);
      widget.value=expr(p.value);
      if (widget.value.type!=='int') fail(n,'Expected integer meter value');
    } else {
      widget.label=content(n,children,tag==='button'?36:w);
      if (tag==='button') {
        const id=str('id',32);
        if (!id.trim()||ids.has(id)||w!==40||buttons.length>=12) fail(n,'Expected a unique full-row button (limit 12)');
        ids.add(id);
        Object.assign(widget,{id,index:buttons.length,handlers:{enter:handler(p.onActivate??n)}});
        if (p.onLeft) widget.handlers.left=handler(p.onLeft);
        if (p.onRight) widget.handlers.right=handler(p.onRight);
        buttons.push(widget);
      } else {
        widget.align=p.align?str('align',6):'center';
        if (!['start','center','end'].includes(widget.align)) fail(n,'Invalid alignment');
      }
    }
    widgets.push(widget);
  }
  const ret=body.at(-1);
  if (!ret||!ts.isReturnStatement(ret)) fail(fn,'Expected return of a layer');
  visit(ret.expression,{x:0,y:0,w:40,h:15},0);
  if (!widgets.length) fail(fn,'Empty application');
  return {title,widgets,buttons,initial:[...slots.values()].map(s=>s.value)};
}

function desktop({widgets,buttons,initial}) {
  const controls=buttons.map(b=>b.id);
  const lines=widgets.map(w=>{
    const props={x:w.x,y:w.y,w:w.w,h:1,fg:w.fg,bg:w.bg,align:w.align};
    if (w.tag==='meter')
      return "h('text',"+q(props)+",bar("+w.value.js+","+w.max+","+w.w+"))";
    const label=w.label.map(v=>'String('+v.js+')').join('+');
    if (w.tag==='text') return "h('text',"+q(props)+","+label+")";
    return "h('button',{..."+q({...props,id:w.id,focusStyle:{fg:0,bg:14}})+
      ",onActivate:()=>act("+w.index+",'enter')},"+label+")";
  });
  const handlers=buttons.flatMap(b=>Object.entries(b.handlers).map(([key,steps])=>
    "    if (i==="+b.index+" && key==='"+key+"') { "+steps.map(s=>s.js).join(' ')+" }"));
  return `import {createElement as h,runView} from '@lowtolerance/taf';
const bound=n=>Math.max(0,Math.min(9999,n));
function bar(value,max,width) {
  const n=Math.floor(Math.min(value,max)*width/max);
  return '█'.repeat(n)+'░'.repeat(width-n);
}
export default function portable(ui) {
  const s=${q(initial)},ids=${q(controls)};
  function act(i,key) {
${handlers.join('\n')}
  }
  return runView(ui,({cols,rows})=>h('layer',{
    x:Math.max(0,Math.floor((cols-40)/2)),y:Math.max(0,Math.floor((rows-15)/2)),w:40,h:15},
    ${lines.join(',\n    ')}
  ),{pointer:true,initialFocus:ids[0],onKey({key},ctx) {
    if (key.name==='escape'||key.ch==='q') return ctx.exit();
    const i=ids.indexOf(ctx.focused);
    if (i<0) return;
    if (key.name==='down'||key.name==='up')
      ctx.focus(ids[(i+ids.length+(key.name==='down'?1:-1))%ids.length]);
    else act(i,key.name);
  }});
}
`;
}
function native({widgets,buttons,initial},i) {
  const id='portable_'+i;
  const lines=[];
  for (const w of widgets) {
    const color=w.fg+16*w.bg;
    if (w.tag==='meter') {
      lines.push('taf_meter(v,'+w.x+','+w.y+','+w.w+',('+w.value.c+')*'+w.w+'/'+w.max+','+color+');');
      continue;
    }
    const fmt=w.label.map(p=>p.type==='text'?'%s':'%d').join('');
    lines.push('snprintf(line,sizeof line,"'+fmt+'",'+w.label.map(p=>p.c).join(',')+');');
    if (w.tag==='button') lines.push('taf_button(v,'+w.y+',line,s->focus=='+w.index+' ? 224 : '+color+');');
    else {
      const offset=w.align==='start'?'0':'('+w.w+'-strlen(line))'+(w.align==='center'?'/2':'');
      lines.push('taf_text(v,'+w.x+'+'+offset+','+w.y+',line,'+color+');');
    }
  }
  const cases=buttons.flatMap(b=>Object.entries(b.handlers).map(([key,steps])=>
    '    if (s->focus=='+b.index+' && e.id==TAF_'+key.toUpperCase()+') { '+steps.map(a=>a.c).join(' ')+' return true; }'));
  return `static bool ${id}_mount(taf_core *c) {
    *(taf_portable *)c->state = (taf_portable){.v={${initial.join(',')||0}}};
    return true;
}
static bool ${id}_event(taf_core *c,taf_event e) {
    taf_portable *s=c->state;
    if (e.kind!=TAF_KEY_EVENT) return false;
    if (taf_navigate(e.id,&s->focus,${buttons.length})) return true;
${cases.join('\n')}
    return false;
}
static void ${id}_view(taf_canvas *v,const void *state) {
    const taf_portable *s=state;
    char line[128];
    (void)s; (void)line;
    ${lines.join('\n    ')}
}
`;
}

export function compileApps(inputs) {
  if (!inputs.length||inputs.length>16) throw RangeError('Expected 1..16 portable apps');
  const titles=new Set(['Pedalboard','Tempo light','Presets']);
  const apps=inputs.map(({name,source},i)=>{
    const ir=parse(normalize(source),name);
    if (titles.has(ir.title)) throw SyntaxError(name+':1:1 Duplicate launcher title');
    titles.add(ir.title);
    return {title:ir.title,desktop:'// Generated JSX '+digest(source)+'\n'+desktop(ir),native:native(ir,i)};
  });
  const registry=apps.map(({title},i)=>'    {'+q(title)+',{portable_'+i+'_mount,portable_'+i+'_event,portable_'+i+'_view,NULL}},');
  const header='// Generated by npm run build:portable. Do not edit.\n#pragma once\n'+
    inputs.map(a=>'// '+digest(a.source)+'\n').join('')+
    'static inline int portable_bound(int n) { return n<0 ? 0 : n>9999 ? 9999 : n; }\n'+
    apps.map(a=>a.native).join('\n')+
    'static const struct { const char *title; taf_app app; } portable_apps[] = {\n'+registry.join('\n')+
    '\n};\nenum { PORTABLE_COUNT = sizeof portable_apps/sizeof *portable_apps };\n';
  return {header,apps};
}

export function buildApps(check=false) {
  const names=readdirSync(appDir).filter(f=>f.endsWith('.jsx')).sort();
  const inputs=names.map(name=>{
    if (!/^[a-z][a-z0-9-]{0,39}\.jsx$/.test(name)) throw Error('Invalid portable app filename '+name);
    return {name,source:readFileSync(new URL(name,appDir),'utf8')};
  });
  const out=compileApps(inputs);
  const files=names.map((name,i)=>[new URL(name.slice(0,-1),appDir),out.apps[i].desktop]);
  for (const [file] of files) {
    if (existsSync(file)&&!readFileSync(file,'utf8').startsWith('// Generated JSX '))
      throw Error('Refusing to overwrite existing source '+fileURLToPath(file));
  }
  for (const [file,data] of [...files,[header,out.header]]) {
    if (existsSync(file)&&normalize(readFileSync(file,'utf8'))===data) continue;
    if (check) throw Error('Stale output '+fileURLToPath(file)+'. Run npm run build:portable');
    writeFileSync(file,data);
  }
  return names.map(name=>name.slice(0,-4));
}
