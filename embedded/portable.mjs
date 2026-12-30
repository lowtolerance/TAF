// Lower a bounded JSX component to desktop TAF and native C. Never evaluate
// source or inject identifiers into generated code. State lives in typed slots.
import {nativeText,pvCase,pvCompare,pvLine,pvText} from './portable-text.mjs';
import {strWidth} from '@lowtolerance/taf/term/width';
import {encodeCP437} from '@lowtolerance/taf/term/cp437';
import {pvOp,pvFixed} from './portable-values.mjs';
import {fetchInt,fetchJSON} from './portable-http.mjs';
import ts from 'typescript';
import {createHash} from 'node:crypto';
import {existsSync,readFileSync,readdirSync,writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';

export const appDir=new URL('../examples/portable/',import.meta.url);
const header=new URL('esp32s3/main/portable_apps.h',import.meta.url);
const q=JSON.stringify;
const cBytes=bytes=>'"'+Array.from(bytes,b=>b>=32&&b<127&&![34,63,92].includes(b)?
  String.fromCharCode(b):'\\'+b.toString(8).padStart(3,'0')).join('')+'"';
const cText=text=>cBytes(Buffer.from(text));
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
  let unicode=false;
  function string(n,text,max=160) {
    if (typeof text!=='string'||/[\p{Cc}\p{Cs}\u2028\u2029\u202a-\u202e\u2066-\u2069]/u.test(text))
      fail(n,'Expected printable Unicode');
    text=text.normalize('NFC');
    if (Buffer.byteLength(text)>160||strWidth(text)>max) fail(n,'Text exceeds byte or cell limit');
    if (/[^ -~]/.test(text)||text.length>40) unicode=true;
    return text;
  }
  const val=(type,js,c=js,size=type==='int'?4:1)=>({type,js,c,size});
  let documentName,decimals=false;
  const strings=[];
  const fields=[],aliases=new Map(),loads=[];
  function pathOf(node) {
    let n=node;
    const parts=[];
    while (ts.isPropertyAccessExpression(n)||ts.isElementAccessExpression(n)) {
      if (n.questionDotToken) fail(n,'Optional paths are unsupported');
      const arg=n.argumentExpression;
      const key=n.name?.text??(arg&&ts.isStringLiteral(arg)?arg.text:String(integer(arg,0,9999)));
      if (!/^(?:[a-zA-Z_][a-zA-Z0-9_-]*|0|[1-9][0-9]*)$/.test(key)) fail(n,'Invalid JSON key');
      parts.unshift(key);
      n=n.expression;
    }
    if (!ts.isIdentifier(n)||(!aliases.has(n.text)&&n.text!==documentName)) fail(node,'Expected JSON path');
    const alias=aliases.get(n.text);
    const path=[alias?.path,...parts].filter(Boolean).join('.');
    if (path.length>128||path.split('.').length>12) fail(node,'JSON path too deep or long');
    return {path,guard:alias?.guard??-1,row:alias?.row??0};
  }
  function project(node,kind,width) {
    const {path,guard,row}=pathOf(node);
    const spec=[kind,width,guard,row].join(',')+':'+path;
    let i=fields.indexOf(spec);
    if (i<0) i=fields.push(spec)-1;
    if (i>=24) fail(node,'Expected at most 24 JSON fields including expanded rows');
    return i;
  }
  const body=fn.body.statements;
  const names=new Set(),setters=new Map(),lists=new Map(),locals=new Map();
  const effects=[],tasks=[],watched=new Set();
  function bind(n) {
    if (!n||!ts.isIdentifier(n)||names.has(n.text)) fail(n,'Expected unique identifier');
    names.add(n.text);
    return n.text;
  }
  function call(n,id) {
    return n&&ts.isCallExpression(n)&&!n.questionDotToken&&n.expression.getText()===id;
  }
  for (const stmt of body.slice(0,-1)) {
    if (ts.isExpressionStatement(stmt)&&call(stmt.expression,'useEffect')) {
      const args=stmt.expression.arguments;
      if (args.length!==2||!ts.isArrayLiteralExpression(args[1])||effects.length>=8)
        fail(stmt,'Expected useEffect(callback, [state]) (limit 8)');
      const deps=args[1].elements.map(d=>{
        const length=ts.isPropertyAccessExpression(d)&&!d.questionDotToken&&d.name.text==='length';
        const dep=slot(length?d.expression:d);
        if (length!==(dep.type==='list')) fail(d,'Depend on scalar state or list.length');
        return dep.i;
      });
      for (const i of deps) watched.add(i);
      const textDeps=deps.map(i=>[...slots.values()][i].string);
      effects.push({deps,textDeps,steps:handler(args[0],true)});
      continue;
    }
    if (!ts.isVariableStatement(stmt)||effects.length) fail(stmt,'Declare state before effects');
    const decl=stmt.declarationList,hook=!!(decl.flags & ts.NodeFlags.Const);
    if (!hook&&!(decl.flags & ts.NodeFlags.Let)) fail(stmt,'Expected let state or const hook');
    for (const d of decl.declarations) {
      let v=d.initializer,key=d.name,setter;
      if (!v||slots.size>=16) fail(d,'Expected initialized state (limit 16)');
      if (hook&&call(v,'useJSON')) {
        if (documentName||v.arguments.length) fail(d,'Expected one useJSON() per app');
        documentName=bind(key);
        continue;
      }
      if (hook&&call(v,'useList')) {
        const k=bind(key),[seed,cap]=v.arguments;
        const limit=integer(cap,1,12);
        if (lists.size>=4||v.arguments.length!==2||!ts.isArrayLiteralExpression(seed)||seed.elements.length>limit)
          fail(d,'Expected useList([integers], capacity) (limit 4 lists)');
        const values=seed.elements.map(x=>integer(x,0,9999));
        const list={i:slots.size,type:'list',value:values.length,index:lists.size,values,limit};
        lists.set(k,list);
        slots.set(k,list);
        continue;
      }
      if (hook) {
        if (!call(v,'useState')||v.arguments.length!==1||!ts.isArrayBindingPattern(key)||key.elements.length!==2||
            key.elements.some(e=>!ts.isBindingElement(e)||e.initializer||e.dotDotDotToken))
          fail(d,'Expected const [value, setter] = useState(literal)');
        setter=bind(key.elements[1].name);
        key=key.elements[0].name;
        v=v.arguments[0];
      }
      if (ts.isStringLiteral(v)||ts.isNoSubstitutionTemplateLiteral(v)) {
        if (strings.length>=4) fail(v,'Expected at most four string variables');
        unicode=true;
        const value=string(v,v.text);
        slots.set(bind(key),{i:slots.size,hook,type:'text',string:strings.length,value});
        if (hook) setters.set(setter,slots.get(key.text));
        strings.push(value);
        continue;
      }
      const scaled=call(v,'decimal')&&v.arguments.length===1
        ? literalDecimal(v.arguments[0])??integer(v.arguments[0],0,9999)*10000
        : literalDecimal(v);
      if (scaled!==undefined) {
        decimals=true;
        slots.set(bind(key),{i:slots.size,hook,type:'decimal',value:scaled});
        if (hook) setters.set(setter,slots.get(key.text));
        continue;
      }
      const flag=[ts.SyntaxKind.TrueKeyword,ts.SyntaxKind.FalseKeyword].includes(v.kind);
      const state={i:slots.size,hook,type:flag?'bool':'int',value:flag?v.kind===ts.SyntaxKind.TrueKeyword:integer(v,0,9999)};
      slots.set(bind(key),state);
      if (hook) setters.set(setter,state);
    }
  }
  function slot(n) {
    if (!n || !ts.isIdentifier(n)||!slots.has(n.text)) fail(n,'Unknown local state');
    return slots.get(n.text);
  }
  function literalDecimal(n) {
    const negative=ts.isPrefixUnaryExpression(n)&&n.operator===ts.SyntaxKind.MinusToken;
    const token=negative?n.operand:n;
    if (!ts.isNumericLiteral(token)) return;
    const raw=token.getText();
    if (!negative&&!raw.includes('.')) return;
    if (!/^(?:\d{1,4}(?:\.\d{0,4})?|\.\d{1,4})$/.test(raw))
      fail(n,'Expected decimal with at most four digits on each side');
    const [whole,fraction='']=raw.split('.');
    decimals=true;
    return (negative?-1:1)*(Number(whole)*10000+Number(fraction.padEnd(4,'0')));
  }
  function promote(n,a) {
    decimals=true;
    if (a.type==='decimal') return a;
    if (a.type!=='int') fail(n,'Expected a number');
    return val('decimal','('+a.js+'*10000)','('+a.c+'*10000)');
  }
  function fixed(a,digits) {
    return val('text','pvFixed('+a.js+','+digits+')','pv_fixed('+a.c+','+digits+').data',digits===4?10:6+(digits?digits+1:0));
  }
  function method(n,sub) {
    const a=sub(n.expression.expression),name=n.expression.name.text,args=n.arguments;
    if (name==='toFixed'&&args.length===1)
      return fixed(promote(n,a),integer(args[0],0,4));
    if (a.type!=='text') fail(n,'Expected text receiver');
    unicode=true;
    if (name==='slice'&&(args.length===1||args.length===2)) {
      const start=integer(args[0],0,160),end=args.length===2?integer(args[1],0,160):160;
      return val('text','pvText('+a.js+','+start+','+end+')','pv_slice('+a.c+','+start+','+end+').data',
        Math.max(0,Math.min(end,a.size)-start));
    }
    if (['toUpperCase','toLowerCase','trim'].includes(name)&&!args.length) {
      const c=name==='trim'?'pv_trim('+a.c+')':'pv_case('+a.c+','+(name==='toUpperCase')+')';
      return val('text',name==='trim'?'('+a.js+').replace(/^ +| +$/g,"")':'pvCase('+a.js+','+(name==='toUpperCase')+')',c+'.data',a.size);
    }
    if (['includes','startsWith','endsWith','replace'].includes(name)&&args.length===(name==='replace'?2:1)) {
      const [b,r]=args.map(sub);
      if (b.type!=='text'||(r&&r.type!=='text')) fail(n,'Expected string arguments');
      if (r) return val('text','pvText(('+a.js+').replace('+b.js+',()=>'+r.js+'))',
        'pv_replace('+a.c+','+b.c+','+r.c+').data',Math.min(160,a.size+r.size));
      const fn={includes:'strstr',startsWith:'pv_starts',endsWith:'pv_ends'}[name];
      return val('bool','('+a.js+').'+name+'('+b.js+')','('+fn+'('+a.c+','+b.c+')'+(name==='includes'?'!=NULL':'')+')');
    }
    fail(n,'Unsupported string method or arity');
  }
  function expr(node,depth=0) {
    const n=unwrap(node);
    if (!n||depth>12) fail(n,'Expected a bounded expression');
    const sub=x=>expr(x,depth+1);
    const literal=literalDecimal(n);
    if (literal!==undefined) return val('decimal','('+literal+')');
    if (call(n,'decimal')&&n.arguments.length===1) return promote(n,sub(n.arguments[0]));
    if (call(n,'jsonNumber')&&n.arguments.length===1) {
      decimals=true;
      const i=project(n.arguments[0],'d',4);
      return val('decimal',"Number(fields["+i+"].replace('.',''))",'pv_read(s->fields['+i+'])');
    }
    if (ts.isCallExpression(n)&&!n.questionDotToken&&ts.isPropertyAccessExpression(n.expression)&&!n.expression.questionDotToken)
      return method(n,sub);
    if (call(n,'jsonText')||call(n,'jsonDecimal')||call(n,'jsonCount')) {
      const kind=call(n,'jsonText')?'t':call(n,'jsonDecimal')?'d':'a';
      if (n.arguments.length!==(kind==='a'?1:2)) fail(n,'Invalid JSON arguments');
      const width=kind==='a'?9999:integer(n.arguments[1],kind==='d'?0:1,kind==='d'?4:160);
      if (kind==='t') unicode=true;
      const i=project(n.arguments[0],kind,width);
      if (kind==='a') return val('int','Number(fields['+i+'])','atoi(s->fields['+i+'])');
      return val('text','fields['+i+']','s->fields['+i+']',kind==='t'?width:5+(width?width+1:0));
    }
    if (ts.isIdentifier(n)) {
      if (locals.has(n.text)) return locals.get(n.text);
      const s=slot(n);
      if (s.type==='text') return {...val('text','s['+s.i+']','s->strings['+s.string+'].data',160),stateText:true};
      if (s.type==='list') fail(n,'Use list.length or list.map');
      return val(s.type,'s['+s.i+']','s->v['+s.i+']');
    }
    if (ts.isPropertyAccessExpression(n)&&!n.questionDotToken&&n.name.text==='length') {
      const l=ts.isIdentifier(n.expression)&&slots.get(n.expression.text);
      if (l?.type==='list') return val('int','s['+l.i+']','s->v['+l.i+']');
      const a=sub(n.expression);
      if (a.type!=='text') fail(n,'Expected list or string');
      unicode=true;
      return val('int','Array.from('+a.js+').length','pv_len('+a.c+')');
    }
    if (ts.isNumericLiteral(n)) return val('int',String(integer(n,0,9999)));
    if (n.kind===ts.SyntaxKind.TrueKeyword||n.kind===ts.SyntaxKind.FalseKeyword) return val('bool',n.getText());
    if (ts.isStringLiteral(n)||ts.isNoSubstitutionTemplateLiteral(n)) {
      const str=string(n,n.text);
      return val('text',q(str),cText(str),strWidth(str));
    }
    if (ts.isPrefixUnaryExpression(n)&&n.operator===ts.SyntaxKind.MinusToken) {
      const a=promote(n,sub(n.operand));
      return val('decimal','(-('+a.js+'))','(-('+a.c+'))');
    }
    if (ts.isPrefixUnaryExpression(n)&&n.operator===ts.SyntaxKind.ExclamationToken) {
      const a=sub(n.operand);
      if (a.type!=='bool') fail(n,'Expected boolean operand');
      return val('bool','(!'+a.js+')','(!'+a.c+')');
    }
    if (ts.isConditionalExpression(n)) {
      const t=sub(n.condition);
      let a=sub(n.whenTrue),b=sub(n.whenFalse);
      if (a.type==='decimal'||b.type==='decimal') {
        a=promote(n,a);
        b=promote(n,b);
      }
      if (t.type!=='bool'||a.type!==b.type) fail(n,'Conditional needs boolean and matching branches');
      const format=k=>'('+t[k]+' ? '+a[k]+' : '+b[k]+')';
      return val(a.type,format('js'),format('c'),Math.max(a.size,b.size));
    }
    if (ts.isBinaryExpression(n)) {
      const a=sub(n.left),b=sub(n.right),op=n.operatorToken.getText();
      const comparison=['===','!==','>','<','>=','<='].includes(op);
      const cop=op.replace('===','==').replace('!==','!=');
      if (a.type==='text'||b.type==='text') {
        if (a.type!==b.type) fail(n,'Expected two strings');
        unicode=true;
        if (op==='+') return val('text','pvText('+a.js+'+'+b.js+')',
          'pv_join('+a.c+','+b.c+').data',Math.min(160,a.size+b.size));
        if (!comparison) fail(n,'Unsupported text operator');
        return val('bool','(pvCompare('+a.js+','+b.js+')'+op+'0)','(strcmp('+a.c+','+b.c+')'+cop+'0)');
      }
      if (a.type==='decimal'||b.type==='decimal') {
        const x=promote(n,a),y=promote(n,b);
        if (comparison) return val('bool','('+x.js+op+y.js+')','('+x.c+cop+y.c+')');
        if (!['+','-','*','/'].includes(op)) fail(n,'Unsupported decimal operator');
        return val('decimal',"pvOp("+x.js+",'"+op+"',"+y.js+")","pv_op("+x.c+",'"+op+"',"+y.c+")");
      }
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
  // One settlement per site. Continuations are synchronous state actions,
  // never arbitrary callbacks inside the transport.
  function promise(node,effect,binding=false) {
    let op=node;
    function take(name,required=true) {
      if (!op||!ts.isCallExpression(op)||op.questionDotToken||!ts.isPropertyAccessExpression(op.expression)||
          op.expression.questionDotToken||op.expression.name.text!==name) {
        if (required) fail(node,'Expected .'+name+'(handler)');
        return [];
      }
      const cb=op.arguments[0];
      if (op.arguments.length!==1||!ts.isArrowFunction(cb)||cb.modifiers||
          cb.parameters.length>(name==='finally'?0:1)||cb.parameters.some(p=>p.initializer||p.dotDotDotToken))
        fail(op,'Expected synchronous promise callback');
      const key=cb.parameters.length?bind(cb.parameters[0].name):null;
      if (key) locals.set(key,val('int','value','value'));
      const actions=handler(cb,effect,true);
      if (key) { locals.delete(key); names.delete(key); }
      op=op.expression.expression;
      return actions;
    }
    let done=[],bad=[],good=[];
    if (binding) {
      if (!call(op,'Promise.resolve')) {
        if (!ts.isCallExpression(op)||op.questionDotToken||!ts.isPropertyAccessExpression(op.expression)||
            op.expression.questionDotToken||op.expression.name.text!=='catch'||op.arguments.length!==1)
          fail(node,'Awaited requests need .catch(() => fallback)');
        const cb=op.arguments[0];
        if (!ts.isArrowFunction(cb)||cb.parameters.length||cb.modifiers) fail(cb,'Expected fallback expression');
        const v=expr(cb.body);
        if (v.type!=='int') fail(cb,'Expected integer fallback');
        bad=[{js:'value = '+v.js+';',c:'value = '+v.c+';'}];
        op=op.expression.expression;
      }
    } else {
      done=take('finally',false);
      bad=take('catch');
      good=take('then');
    }
    const secure=call(op,'fetchJSON');
    if (!ts.isCallExpression(op)||op.questionDotToken||op.arguments.length!==(secure?2:1))
      fail(node,'Expected promise source');
    const id=tasks.length,arg=op.arguments[0];
    let start;
    if (secure||call(op,'fetchInt')) {
      let spec;
      if (secure) {
        const field=op.arguments[1];
        if (!ts.isStringLiteral(arg)||arg.text.length>256||arg.text.includes('??')||
            !/^https:\/\/(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}(?:\/[a-zA-Z0-9_.~%/?=&+-]*)?$/.test(arg.text))
          fail(arg,'Expected literal HTTPS DNS endpoint without credentials, port or fragment');
        if (!URL.canParse(arg.text)) fail(arg,'Invalid HTTPS endpoint');
        const url=new URL(arg.text);
        if (url.href!==arg.text&&url.href!==arg.text+'/') fail(arg,'Use canonical HTTPS URL');
        if (documentName&&ts.isIdentifier(field)&&field.text===documentName) {
          if (loads.length) fail(field,'One JSON document request per app');
          spec=arg.text+'|@';
        } else {
          if (!ts.isStringLiteral(field)||field.text.length>128||
              !/^(?:[A-Za-z_][A-Za-z0-9_-]*|0|[1-9][0-9]*)(?:\.(?:[A-Za-z_][A-Za-z0-9_-]*|0|[1-9][0-9]*)){0,11}$/.test(field.text))
            fail(field,'Expected dotted JSON field or index');
          spec=arg.text+'|'+field.text;
        }
      } else {
        if (!ts.isStringLiteral(arg)||!/^\/[a-zA-Z0-9_-]+(?:\/[a-zA-Z0-9_-]+)*$/.test(arg.text)||arg.text.length>80)
          fail(arg,'Expected local endpoint path (80 characters max)');
        spec=arg.text;
      }
      const slot=tasks.filter(t=>t.network).length;
      if (slot>=2) fail(op,'Expected at most two network sites');
      start={network:true,secure,document:spec.endsWith('|@')};
      const emit=plan=>{
        const path=q(spec+plan);
        start.js='request('+id+','+path+');';
        start.c='portable_get(c,'+id+','+slot+','+path+');';
      };
      if (start.document) loads.push(emit);
      else emit('');
    } else {
      const reject=call(op,'Promise.reject');
      if (!reject&&!call(op,'Promise.resolve')) fail(op,'Unsupported promise source');
      const v=expr(arg);
      if (v.type!=='int') fail(arg,'Expected integer promise value');
      start={js:'settle('+id+',Promise.'+(reject?'reject':'resolve')+'('+v.js+'));',
        c:'s->result['+id+'] = '+v.c+'; taf_schedule(c,'+id+',0,0);',reject};
    }
    tasks.push({good,bad,done,...start});
    return start;
  }
  function handler(n,effect=false,callback=false) {
    if (!n||!ts.isArrowFunction(n)||(!callback&&n.parameters.length)) fail(n,'Expected arrow handler');
    const async=n.modifiers?.[0]?.kind===ts.SyntaxKind.AsyncKeyword;
    const steps=ts.isBlock(n.body)?n.body.statements.map(x=>ts.isExpressionStatement(x)?x.expression:ts.isVariableStatement(x)?x:null):[n.body];
    if (!steps.length||steps.length>16) fail(n,'Expected 1..16 actions');
    const result=[];
    let target=result,settlement=false,local;
    for (const step of steps) {
      const a=unwrap(step);
      if (!a) fail(n,'Expected action');
      if (ts.isVariableStatement(a)) {
        const decl=a.declarationList,d=decl.declarations[0];
        if (callback||!async||target!==result||tasks.length>=8||!(decl.flags&ts.NodeFlags.Const)||
            decl.declarations.length!==1||!d.initializer||!ts.isAwaitExpression(d.initializer))
          fail(a,'Expected const value = await promise');
        result.push(promise(d.initializer.expression,effect,true));
        target=tasks.at(-1).done;
        local=bind(d.name);
        locals.set(local,val('int','value','value'));
        continue;
      }
      const awaited=ts.isAwaitExpression(a);
      const op=awaited?a.expression:a;
      if (awaited||(ts.isCallExpression(op)&&ts.isPropertyAccessExpression(op.expression)&&
          ['then','catch','finally'].includes(op.expression.name.text))) {
        if (callback||async!==awaited||target!==result||tasks.length>=8)
          fail(a,'Expected one async operation per handler (8 sites per app)');
        if (call(op,'delay')&&op.arguments.length===1&&awaited) {
          const ms=integer(op.arguments[0],1,60000),id=tasks.length;
          target=[];
          tasks.push(target);
          result.push({js:'schedule('+id+','+ms+');',c:'taf_schedule(c,'+id+','+ms+',0);'});
        } else {
          result.push(promise(op,effect));
          settlement=true;
          target=tasks.at(-1).done;
          if (!awaited&&step!==steps.at(-1)) fail(a,'Place promise last or await it');
        }
        continue;
      }
      let dest,rhs;
      if (ts.isCallExpression(a)&&!a.questionDotToken) {
        const f=a.expression,args=a.arguments;
        if (ts.isPropertyAccessExpression(f)&&!f.questionDotToken) {
          const l=slot(f.expression),op=f.name.text;
          if (l.type!=='list'||!['push','pop','clear','shift'].includes(op)||args.length!==Number(op==='push'))
            fail(a,'Expected list.push(integer), pop(), shift() or clear()');
          if (effect&&watched.has(l.i)) fail(a,'Effect writes a watched dependency');
          const v=args.length?expr(args[0]):null;
          if (v&&v.type!=='int') fail(a,'Expected integer item');
          function mutate(size,data,value) {
            if (op==='push') return 'if ('+size+' < '+l.limit+') { '+data+'['+size+'] = '+value+'; '+size+'++; }';
            if (op==='clear') return size+' = 0;';
            const move=op==='shift'?'for (int j=1;j<'+size+';j++) '+data+'[j-1] = '+data+'[j]; ':'';
            return 'if ('+size+') { '+move+size+'--; }';
          }
          target.push({js:mutate('s['+l.i+']','items['+l.index+']',v?.js).replace('for (int','for (let'),
            c:mutate('s->v['+l.i+']','s->items['+l.index+']',v?.c)});
          continue;
        }
        if (!ts.isIdentifier(f)||!setters.has(f.text)||args.length!==1) fail(a,'Expected state setter');
        dest=setters.get(f.text);
        rhs=args[0];
      } else {
        if (!ts.isBinaryExpression(a)||a.operatorToken.kind!==ts.SyntaxKind.EqualsToken) fail(a,'Expected assignment');
        dest=slot(a.left);
        if (dest.hook||dest.type==='list') fail(a,'Use hook setter or list method');
        rhs=a.right;
      }
      if (effect&&watched.has(dest.i)) fail(a,'Effect writes a watched dependency');
      const v=dest.type==='decimal'?promote(rhs,expr(rhs)):expr(rhs);
      if (v.type==='text'&&dest.type==='text') {
        target.push({js:'s['+dest.i+'] = '+v.js+';',c:'s->strings['+dest.string+'] = pv_slice('+v.c+',0,PV_BYTES);'});
        continue;
      }
      if (v.type!==dest.type) fail(a,'Assignment changes state type');
      target.push({js:'s['+dest.i+'] = '+v.js+';',c:'s->v['+dest.i+'] = '+v.c+';'});
    }
    if (local) { locals.delete(local); names.delete(local); }
    if (async&&!settlement&&(target===result||!target.length)) fail(n,'Expected delay and continuation');
    return result;
  }
  function content(n,children,max) {
    if (children.length!==1) fail(n,'Expected one label or template');
    const ch=children[0],parts=[];
    const literal=(v,t)=>{ t=string(v,t); parts.push(val('text',q(t),cText(t),strWidth(t))); };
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
    for (const [i,part] of parts.entries()) if (part.type==='decimal') parts[i]=fixed(part,4);
    // Retain E16 single-row state labels. Extra content clips at the row edge.
    if (parts.length===1&&parts[0].stateText&&max>=40) return parts;
    if (parts.some(p=>p.type==='bool')||parts.length>13||parts.reduce((sum,p)=>sum+p.size,0)>max)
      fail(n,'Label must fit '+max+' cells with up to six text or integer substitutions');
    return parts;
  }
  let title;
  function visit(node,area,depth) {
    const n=unwrap(node);
    if (!n||depth>6||!(ts.isJsxElement(n)||ts.isJsxSelfClosingElement(n))) fail(n,'Expected JSX element (depth limit 6)');
    const el=n.openingElement??n,tag=el.tagName.getText();
    const props={layer:'x y w h',text:'x y w h fg bg align',button:'id y fg bg onActivate onLeft onRight',meter:'x y w fg bg value max'};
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
      for (const child of children) {
        if (!ts.isJsxExpression(child)) { visit(child,box,depth+1); continue; }
        const map=child.expression;
        if (!map||!ts.isCallExpression(map)||map.questionDotToken||!ts.isPropertyAccessExpression(map.expression)||
            map.expression.questionDotToken||map.expression.name.text!=='map'||map.arguments.length!==1)
          fail(child,'Expected list.map');
        const source=map.expression.expression,cb=map.arguments[0];
        let list;
        if (ts.isCallExpression(source)&&!source.questionDotToken&&ts.isPropertyAccessExpression(source.expression)&&
            !source.expression.questionDotToken&&source.expression.name.text==='slice'&&source.arguments.length===2) {
          integer(source.arguments[0],0,0);
          const limit=integer(source.arguments[1],1,12),root=source.expression.expression;
          list={type:'list',limit,path:pathOf(root).path,guard:project(root,'a',limit)};
        } else list=slot(source);
        if (list.type!=='list'||!ts.isArrowFunction(cb)||cb.modifiers||cb.parameters.length<1||cb.parameters.length>2||
            cb.parameters.some(p=>p.initializer||p.dotDotDotToken)||!ts.isJsxElement(unwrap(cb.body))||
            unwrap(cb.body).openingElement.tagName.getText()!=='text') fail(child,'Expected (item, index) => <text>');
        const args=cb.parameters.map(p=>bind(p.name));
        for (let j=0;j<list.limit;j++) {
          if (list.guard!==undefined) aliases.set(args[0],{path:[list.path,String(j)].filter(Boolean).join('.'),guard:list.guard,row:j});
          else locals.set(args[0],val('int','items['+list.index+']['+j+']','s->items['+list.index+']['+j+']'));
          if (args[1]) locals.set(args[1],val('int',String(j)));
          if (j>=box.h) fail(child,'List exceeds available rows');
          visit(cb.body,{...box,y:box.y+j,h:box.h-j},depth+1);
          widgets.at(-1).guard=list.guard!==undefined?
            {js:'Number(fields['+list.guard+'])>'+j,c:'atoi(s->fields['+list.guard+'])>'+j}:
            {js:'s['+list.i+']>'+j,c:'s->v['+list.i+']>'+j};
        }
        for (const k of args) { aliases.delete(k); locals.delete(k); names.delete(k); }
      }
      return;
    }
    const rows=tag==='text'&&p.h?h:1;
    if (rows>1) unicode=true;
    if (rows>1&&(aliases.size||locals.size)) fail(n,'Mapped text has one row per item');
    if (widgets.length+rows>32) fail(n,'Too many widgets');
    for (let j=0;j<rows;j++) for (let i=0;i<w;i++) {
      const cell=(box.y+j)*40+box.x+i;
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
      widget.label=content(n,children,tag==='button'?36:w*rows);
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
    for (let row=0;row<rows;row++) widgets.push({...widget,row,y:box.y+row});
  }
  const ret=body.at(-1);
  if (!ret||!ts.isReturnStatement(ret)) fail(fn,'Expected return of a layer');
  visit(ret.expression,{x:0,y:0,w:40,h:15},0);
  if (documentName) {
    if (!loads.length||!fields.length) fail(fn,'useJSON requires fetchJSON and displayed fields');
    loads[0](fields.join(';'));
  }
  if (!widgets.length) fail(fn,'Empty application');
  return {title,widgets,buttons,tasks,effects,strings,decimals,unicode,lists:[...lists.values()].map(l=>l.values),initial:[...slots.values()].map(s=>s.value)};
}

// Effects run in declaration order after a complete action. A later effect
// cannot write an earlier dependency, so one pass always settles.
function effectCode(effects,lang) {
  const native=lang==='c',state=native?'s->v':'s',prev=native?'s->previous':'previous';
  return effects.map(({deps,textDeps,steps})=>{
    const checks=deps.map((i,j)=>native&&textDeps[j]!==undefined?
      'strcmp(s->prior['+textDeps[j]+'].data,s->strings['+textDeps[j]+'].data)':prev+'['+i+'] !='+(native?'':'=')+' '+state+'['+i+']');
    return '    if ('+['mount',...checks].join(' || ')+') { '+steps.map(a=>a[lang]).join(' ')+' }';
  }).join('\n');
}
const actions=(steps,k)=>steps.map(a=>a[k]).join(' ');
function settled(task,k) {
  return 'if (ok) { '+actions(task.good,k)+' } else { '+actions(task.bad,k)+' } '+actions(task.done,k);
}
function promisesJS(tasks,effects) {
  if (!tasks.some(t=>t.good)) return '';
  return `  const pending=new Map();
  function settle(id,promise,abort=()=>{}) {
    pending.get(id)?.();
    pending.set(id,abort);
    function finish(ok,value) {
      if (closed||pending.get(id)!==abort) return;
      pending.delete(id);
      abort();${tasks.some(t=>t.document)?`
      if (ok && id===${tasks.findIndex(t=>t.document)}) {
        if (Array.isArray(value)) { fields=value; value=1; }
        else { ok=false; value=0; }
      }`:''}
      if (!Number.isInteger(value)||value<0||value>9999) { ok=false; value=0; }
      switch (id) {
${tasks.map((t,i)=>t.good?'        case '+i+': '+settled(t,'js')+' break;':'').join('\n')}
      }
      ${effects.length?'commit(); ':''}redraw();
    }
    promise.then(v=>finish(true,v),err=>finish(false,err));
  }
`+(tasks.some(t=>t.network)?`  function request(id,path) {
    const controller=new AbortController();
    const timeout=clock.setTimeout(()=>controller.abort(),${tasks.some(t=>t.secure)?"path.startsWith('https:')?12000:3000":"3000"});
    settle(id,Promise.resolve().then(()=>get(path,controller.signal)),()=>{
      clock.clearTimeout(timeout);
      controller.abort();
    });
  }
`:'');
}
function nativeCase(task,i) {
  const label='        case '+i+': ';
  if (!task.good) return label+actions(task,'c')+' break;';
  const load=task.network?
    'int value=portable_poll(c,'+i+'); if (value==INT_MIN) return false; bool ok=value>=0; if (!ok) value=-value-1;':
    'int value=s->result['+i+']; bool ok='+(!task.reject)+';';
  return label+'{ '+load+' (void)value; '+settled(task,'c')+' break; }';
}
function runtimeJS({lists,effects,tasks}) {
  return (tasks.some(t=>t.document)?"  let fields=Array(24).fill('');\n":'')+(lists.length?'  const items='+q(lists)+';\n':'')+
    (effects.length?`  let previous;
  function commit(mount=false) {
${effectCode(effects,'js')}
    previous=s.slice();
  }
`:'')+
    (tasks.length?`  let redraw=()=>{},closed=false;
  const timers=[];
${promisesJS(tasks,effects)}${tasks.some(Array.isArray)?`  function schedule(id,ms) {
    clock.clearTimeout(timers[id]);
    timers[id]=clock.setTimeout(()=>{
      if (closed) return;
      switch (id) {
${tasks.map((steps,i)=>steps.good?'':'        case '+i+': '+actions(steps,'js')+' break;').join('\n')}
      }
      ${effects.length?'commit(); ':''}redraw();
    },ms);
  }
`:''}`:'')+(effects.length?'  commit(true);\n':'');
}
function desktop(ir) {
  const {widgets,buttons,initial,tasks,effects}=ir;
  const timed=tasks.length>0,network=tasks.some(t=>t.network);
  const secure=tasks.some(t=>t.secure);
  const controls=buttons.map(b=>b.id);
  const lines=widgets.map(w=>{
    const props={x:w.x,y:w.y,w:w.w,h:1,fg:w.fg,bg:w.bg,align:w.align};
    if (w.tag==='meter')
      return "h('text',"+q(props)+",bar("+w.value.js+","+w.max+","+w.w+"))";
    let label=w.label.map(v=>'String('+v.js+')').join('+');
    if (ir.unicode) label='pvLine('+label+','+(w.tag==='button'?36:w.w)+','+w.row+')';
    if (w.tag==='text') return (w.guard?w.guard.js+' ? ':'')+"h('text',"+q(props)+","+label+")"+(w.guard?' : null':'');
    return "h('button',{..."+q({...props,id:w.id,focusStyle:{fg:0,bg:14}})+
      ",onActivate:()=>act("+w.index+",'enter')},"+label+")";
  });
  const handlers=buttons.flatMap(b=>Object.entries(b.handlers).map(([key,steps])=>
    "    if (i==="+b.index+" && key==='"+key+"') { "+steps.map(s=>s.js).join(' ')+" }"));
  return `import {createElement as h,runView} from '@lowtolerance/taf';${ir.unicode?"\nimport {charWidth} from '@lowtolerance/taf/term/width';\n"+[pvText,pvCase,pvCompare,pvLine].map(f=>normalize(f.toString())).join('\n'):''}${network?'\n'+normalize(fetchInt.toString()):''}${secure?'\n'+normalize(fetchJSON.toString())+"\nconst transport=(path,signal)=>path.startsWith('https:')?fetchJSON(path,signal):fetchInt(path,signal);":''}
const bound=n=>Math.max(0,Math.min(9999,n));${ir.decimals?'\n'+normalize(pvOp.toString())+'\n'+normalize(pvFixed.toString()):''}
function bar(value,max,width) {
  const n=Math.floor(Math.min(value,max)*width/max);
  return '█'.repeat(n)+'░'.repeat(width-n);
}
export default function portable(ui) {${timed?`
  return runWithClock(ui,globalThis);
}
export function runWithClock(ui,clock${secure?',get=transport':network?',get=fetchInt':''}) {`:''}
  const s=${q(initial)},ids=${q(controls)};
${runtimeJS(ir)}  function act(i,key) {
${handlers.join('\n')}${effects.length?'\n    commit();':''}
  }
  return runView(ui,${timed?'({cols,rows,invalidate})=>{ redraw=invalidate; return ':'({cols,rows})=>'}h('layer',{
    x:Math.max(0,Math.floor((cols-40)/2)),y:Math.max(0,Math.floor((rows-15)/2)),w:40,h:15},
    ${lines.join(',\n    ')}
  )${timed?'; }':''},{pointer:true,initialFocus:ids[0],onKey({key},ctx) {
    if (key.name==='escape'||key.ch==='q') return ctx.exit();
    const i=ids.indexOf(ctx.focused);
    if (i<0) return;
    if (key.name==='down'||key.name==='up')
      ctx.focus(ids[(i+ids.length+(key.name==='down'?1:-1))%ids.length]);
    else act(i,key.name);
  }})${timed?`.finally(()=>{
    closed=true;${tasks.some(t=>t.good)?'\n    for (const abort of pending.values()) abort();':''}
    for (const timer of timers) clock.clearTimeout(timer);
  })`:''};
}
`;
}
function native({widgets,buttons,initial,lists,tasks,effects,strings},i) {
  const id='portable_'+i;
  const lines=[];
  for (const w of widgets) {
    const color=w.fg+16*w.bg;
    if (w.tag==='meter') {
      lines.push('taf_meter(v,'+w.x+','+w.y+','+w.w+',('+w.value.c+')*'+w.w+'/'+w.max+','+color+');');
      continue;
    }
    if (w.guard) lines.push('if ('+w.guard.c+') {');
    lines.push('box=(pv_line){.width='+(w.tag==='button'?36:w.w)+',.row='+w.row+'};');
    for (const part of w.label) {
      if (part.type==='text') lines.push('pv_append(&box,'+part.c+');');
      else lines.push('snprintf(num,sizeof num,"%d",'+part.c+'); pv_append(&box,num);');
    }
    if (w.tag==='button') lines.push('taf_button(v,'+w.y+',line,s->focus=='+w.index+' ? 224 : '+color+');');
    else {
      const offset=w.align==='start'?'0':'('+w.w+'-strlen(line))'+(w.align==='center'?'/2':'');
      lines.push('taf_text(v,'+w.x+'+'+offset+','+w.y+',line,'+color+');');
    }
    if (w.guard) lines.push('}');
  }
  const commit=effects.length?id+'_commit(c,false); ':'';
  const update=effects.length?`static void ${id}_commit(taf_core *c,bool mount) {
    taf_portable *s=c->state;
${effectCode(effects,'c')}
    for (int j=0;j<16;j++) s->previous[j]=s->v[j];${strings.length?'\n    memcpy(s->prior,s->strings,sizeof s->strings);':''}
}
`:'';
  const timers=tasks.length?`    if (e.kind==TAF_TIMER_EVENT) {
        switch (e.id) {
${tasks.map(nativeCase).join('\n')}
        default: return false;
        }
        ${commit}return true;
    }
`:'';
  const cases=buttons.flatMap(b=>Object.entries(b.handlers).map(([key,steps])=>
    '    if (s->focus=='+b.index+' && e.id==TAF_'+key.toUpperCase()+') { '+steps.map(a=>a.c).join(' ')+' '+commit+'return true; }'));
  return `${update}static bool ${id}_mount(taf_core *c) {
    static const int initial[]={${initial.map(v=>typeof v==='string'?0:v).join(',')||0}};
    taf_portable *s=c->state;
    memset(s,0,sizeof *s);
    memcpy(s->v,initial,sizeof initial);${strings.map((v,j)=>'\n    strcpy(s->strings['+j+'].data,'+cText(v)+');').join('')}${lists.map((l,j)=>l.length?'\n    memcpy(s->items['+j+'],(const int[]){'+l.join(',')+'},'+l.length+'*sizeof(int));':'').join('')}${effects.length?'\n    '+id+'_commit(c,true);':''}
    return true;
}
static bool ${id}_event(taf_core *c,taf_event e) {
    taf_portable *s=c->state;
${timers}    if (e.kind!=TAF_KEY_EVENT) return false;
    if (taf_navigate(e.id,&s->focus,${buttons.length})) return true;
${cases.join('\n')}
    return false;
}
static void ${id}_view(taf_canvas *v,const void *state) {
    const taf_portable *s=state;
    pv_line box;
    char *line=box.cells,num[16];
    (void)s; (void)line; (void)num;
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
  const registry=apps.map(({title},i)=>'    {'+cBytes(encodeCP437(title))+',{portable_'+i+'_mount,portable_'+i+'_event,portable_'+i+'_view,NULL}},');
  const header='// Generated by npm run build:portable. Do not edit.\n#pragma once\n'+
    inputs.map(a=>'// '+digest(a.source)+'\n').join('')+
    'static inline int portable_bound(int n) { return n<0 ? 0 : n>9999 ? 9999 : n; }\n'+
    nativeText()+apps.map(a=>a.native).join('\n')+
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
