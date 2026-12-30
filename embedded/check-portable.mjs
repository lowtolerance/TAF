import {buildHTTP,checkHTTP} from './check-http.mjs';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync,mkdtempSync,rmSync,copyFileSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createTestClock,captureApp,assertCleanCapture,assertAccessible} from '@lowtolerance/taf/testing';
import {appDir,buildApps,compileApps} from './portable.mjs';
import {root,native,sources} from './targets.mjs';
import {pack} from './protocol.mjs';

const apps=buildApps(true);
const input=apps.map(id=>({name:id+'.jsx',source:readFileSync(new URL(id+'.jsx',appDir),'utf8')}));
const fixture={name:'practice.jsx',source:`export default function Practice() {
  let minutes=9998;
  return <layer title="Practice">
    <text y={1} align="start">{minutes}</text>
    <text y={3} align="end">{minutes > 9998 ? "At limit" : "Go"}</text>
    <button y={5} id="add" onActivate={()=> minutes = minutes + 1}>Add</button>
  </layer>;
}`};
const compile=source=>compileApps([{...fixture,source}]);
const delayed={name:'delayed.jsx',source:`export default function Delayed() {
  const [value, setValue] = useState(0);
  const [settled, setSettled] = useState(9);
  useEffect(async () => { await delay(100); setSettled(value); }, [value]);
  return <layer title="Delayed">
    <text>{settled}</text>
    <button id="bump" y={2} onActivate={()=>setValue(value+1)}>Increment</button>
  </layer>;
}`};
const rejected={name:'reject.jsx',source:`export default function Rejected() {
  let code=0, done=false;
  return <layer title="Reject">
    <text>{code}</text>
    <text y={2}>{done ? "Settled" : "Idle"}</text>
    <button id="reject" y={5} onRight={async () => {
      const saved = await Promise.reject(503).catch(() => 91);
      code = saved;
    }} onActivate={()=>Promise.reject(42)
      .then(value=>code=value+1).catch(error=>code=error).finally(()=>done=true)}>Reject</button>
  </layer>;
}`};
const values={name:'values.jsx',source:`export default function Values() {
  let label = "  AbC abc  ", cost = -1.125, changes = 0;
  useEffect(()=>changes=changes+1,[label]);
  return <layer title="Values">
    <text y={0}>{label}</text>
    <text y={1}>{label.trim().toLowerCase().replace("abc","Hi").slice(0,8)}</text>
    <text y={2}>{label.includes("abc") && label.trim().endsWith("abc") ? "Match" : "Miss"}</text>
    <text y={3}>{\`Count \${changes} Size \${label.length}\`}</text>
    <text y={4}>{cost.toFixed(2)}</text>
    <text y={5}>{(0.1 + 0.2 === 0.3) ? "Exact" : "Wrong"}</text>
    <text y={6}>{(-0.0001 / 2).toFixed(4)}</text>
    <text y={7}>{(decimal(1) / 3).toFixed(4)}</text>
    <text y={8}>{(9999.9999 * 9999.9999).toFixed(4)}</text>
    <text y={9}>{(0.0001 - 0.0002).toFixed(2)}</text>
    <text y={10}>{(cost / 0).toFixed(2)}</text>
    <text y={11}>{\`\${label.slice(0,5).toUpperCase()}|\${label.slice(2,5).toLowerCase()}\`}</text>
    <button y={13} id="edit" onActivate={()=>{
      label = label.trim().toUpperCase() + "!";
      cost = -cost * 2;
    }} onLeft={()=>label=label} onRight={()=>label=label+label}>Edit</button>
  </layer>;
}`};
for (const [from,to] of [
  ['-1.125','1.12345'],['-1.125','10000.0'],['label.trim()','cost.trim()'],
  ['cost.toFixed(2)','cost.toFixed(5)'],['cost = -cost','cost = label'],
  ['label=label+label','label=cost'],['.toUpperCase()', '.repeat(5)'],
  ['slice(0,8)','slice(0,161)'],['.includes("abc")','.includes(5)'],
]) assert.throws(()=>compile(values.source.replace(from,to)),/practice\.jsx:\d+:\d+/);
const unicode={name:'unicode.jsx',source:`export default function Unicode() {
  let note="${'a'.repeat(158)}",word="Café🎸";
  return <layer title="Échos">
    <text y={0}>{word.slice(3,5)}</text>
    <text y={1}>{\`Size \${note.length} / \${word.length}\`}</text>
    <text y={2}>{word.includes("🎸") ? "Guitar" : "Other"}</text>
    <text y={3}>{word.replace("🎸","Ω").slice(0,10)}</text>
    <text y={4}>{note.slice(157,160)}</text>
    <text y={5} w={5} h={2} align="start">abcd東京</text>
    <button id="append" y={9} onActivate={()=>{ note=note+"é🎸"; word=word.toUpperCase(); }}
      onLeft={()=>note=note+"🎸"} onRight={()=>note=note+"a"}>Écho</button>
  </layer>;
}`};
for (const [from,to] of [
  ['Café🎸','x'.repeat(161)],['Café🎸','🎸'.repeat(41)],['Café🎸','\\u001b[2J'],
  ['Café🎸','\\uD800'],['Café🎸','\\u202e'],['h={2}','h={6}']
]) assert.throws(()=>compile(unicode.source.replace(from,to)),/practice\.jsx:\d+:\d+/);
const generated=compileApps([...input,fixture,delayed,rejected,values,unicode]);
const forecast=input.find(f=>f.name==='forecast.jsx').source;
for (const [from,to] of [
  ['slice(0,4)','slice(0,5)'],['slice(0,4)','slice(1,4)'],['timezone, 32','timezone, 41'],
  ['high,1','high,5'],['report.current','other.current'],['useJSON()','useJSON(1)'],
]) assert.throws(()=>compile(forecast.replace(from,to)),/practice\.jsx:\d+:\d+/);
const watch=input.find(f=>f.name==='watch.jsx').source;
for (const [from,to] of [
  ['https:', 'http:'],['api.github.com','user:pass@api.github.com'],['api.github.com','127.0.0.1'],
  ['api.github.com','api.github.com:8080'],['stargazers_count','a..b'],['stargazers_count','x[1]'],
  ['stargazers_count',''],['"stargazers_count"','stars'],['/repos/','/../'],
]) assert.throws(()=>compile(watch.replace(from,to)),/practice\.jsx:\d+:\d+/);
const tempo=input.find(f=>f.name==='tempo.jsx').source;
for (const [from,to] of [
  ['/tempo','//example.org'],['/tempo','/../admin'],['"/tempo"','bpm'],['fetchInt','fetch'],
  ['.catch(code','.then(code'],['setBpm(value)','setBpm(true)'],['Promise.resolve(120)','Promise.resolve(false)'],
  ['.then(value','.then(async value'],['setPending(false)','setBpm(value)'],
]) assert.throws(()=>compile(tempo.replace(from,to)),/practice\.jsx:\d+:\d+/);
assert.deepEqual(compile(fixture.source),compile(fixture.source.replaceAll('\n','\r\n')));
for (const [from,to] of [
  ['9998','10000'],['9998','process.exit(1)'],['minutes + 1','false'],['minutes + 1','other + 1'],
  ['minutes + 1','minutes * 3'],['id="add"','id="add" bogus={true}'],
  ['<button','<button {...arbitrary}'],['<text y={3}','<text y={1}'],
  ['<text y={3}','<text y={15}'],['<text y={1}','<text w={2} y={1}'],
  ['return <layer','return <browser'],['let minutes','let minutes=0,minutes'],
  ['minutes = minutes + 1','fetch("https://example.org")'],
]) assert.throws(()=>compile(fixture.source.replace(from,to)),/practice\.jsx:\d+:\d+/);
assert.throws(()=>compileApps([fixture,fixture]),/Duplicate/);
assert.throws(()=>compileApps(Array(17).fill(fixture)),/1\.\.16/);

const demo=input.find(f=>f.name==='setlist.jsx').source;
for (const [from,to] of [
  ['3, 7','true'],['7], 5','7], 1'],['7], 5','7], 6'],['queue.push(song)','queue.push(false)'],
  ['setSong(song - 1)','song = 5'],['setSong(song + 1)','setSong(false)'],
  ['[queue.length]','[count]'],['[queue.length]','[queue]'],['(item, index)','(song, index)'],
  ['delay(1000)','fetch(url)'],['delay(1000)','delay(0)'],['delay(1000)','delay(1); await delay(1)'],
]) assert.throws(()=>compile(demo.replace(from,to)),/practice\.jsx:\d+:\d+/);
const dir=mkdtempSync(join(tmpdir(),'taf-e11-'));
const keys=['up','down','left','right','enter','escape','tab','backtab','b','home'];
try {
  // Compile an additional user app into the actual launcher without modifying the checkout.
  const win=process.platform==='win32',exe=join(dir,win?'shell.exe':'shell');
  copyFileSync(join(native,'taf_shell.c'),join(dir,'taf_shell.c'));
  writeFileSync(join(dir,'portable_apps.h'),generated.header);
  execFileSync(process.env.CC||(win?'gcc':'cc'),['-std=c11','-Wall','-Wextra','-Werror','-O2',
    '-DCONFIG_TAF_A2=1','-DCONFIG_TAF_I2S=1','-I',native,
    ...sources.map(f=>join(f==='taf_shell.c'?dir:native,f)),join(root,'esp32s3/native/studio.c'),'-o',exe],{stdio:'inherit'});
  const httpExe=buildHTTP(dir);
  function run(keysIn,silent=0) {
    let time=0;
    const lines=execFileSync(exe,[],{encoding:'utf8',input:keysIn.map(key=>(time+=typeof key==='number'?key:1)+' '+keys.indexOf(key)+'\n').join('')}).trim().split(/\r?\n/);
    assert.equal(lines.length,keysIn.length+1-silent);
    return lines.map(line=>Buffer.from(line.split(' ').at(-1),'hex'));
  }
  const text=grid=>grid.filter((_,i)=>!(i%2)).toString('latin1');
  for (const [id,trace] of [
    ['checklist',['enter','down','enter','tab','enter','down','enter','down','enter','backtab','up','enter']],
    ['scorekeeper',['left','right','enter','down','enter','right','right','left','down','enter','tab','backtab']],
    ['setlist',['right','enter','enter','enter','enter','down','enter','enter',1000,'down','enter','down','enter','up','enter','up','enter']],
    ['delay',['down','enter','enter','up','left','right','right','enter']],
    ['notes',['enter','down','enter']],
    ['unicode',['left','enter','right']],
    ['values',['left','enter','right','right','right']],
    ['forecast',[]],
    ['watch',[]],
    ['tempo',['down','enter']],
    ['reject',['enter','right']],
    ['delayed',['enter','enter',100,'enter',100]],
    ['practice',['enter','enter','tab','up']],
  ]) {
    const index=[...apps,'practice','delayed','reject','values','unicode'].indexOf(id);
    assert.ok(index>=0);
    const js=generated.apps[index].desktop.replace("'@lowtolerance/taf/term/width'",JSON.stringify(import.meta.resolve('@lowtolerance/taf/term/width'))).replace("'@lowtolerance/taf'",JSON.stringify(import.meta.resolve('@lowtolerance/taf')));
    const module=await import('data:text/javascript;base64,'+Buffer.from(js).toString('base64'));
    const open=['right','home',...Array(index+3).fill('down'),'enter'];
    const all=run([...open,...trace,'escape','enter','b','b']);
    const frames=all.slice(open.length,open.length+trace.length+1);
    for (const [i,grid] of frames.entries()) {
      const clock=createTestClock();
      const view=module.runWithClock ? ui=>module.runWithClock(ui,clock) : module.default;
      const report=await captureApp(view,{clock,cols:40,rows:15,mouse:false,
        steps:trace.slice(0,i).map(key=>typeof key==='number'?{advance:key}:{key})});
      assert.equal(clock.pending,0);
      assertCleanCapture(report);
      assertAccessible(report);
      if (id==='notes'&&i===0) {
        const raw=report.frame.ch.join('');
        assert.match(raw,/Café del Mar/);
        assert.match(raw,/東京/);
        assert.ok(raw.includes('🎸'));
      }
      const screen=pack(report.frame);
      const diff=screen.findIndex((v,j)=>v!==grid[j]);
      assert.equal(diff,-1,id+' step '+i+' at '+diff+' desktop='+screen[diff]+' A2='+grid[diff]);
    }
    assert.match(text(all.at(-4)),/APPS/);
    assert.deepEqual(all.at(-3),frames[0],'fresh mount');
    assert.match(text(all.at(-2)),/TRUE BYPASS/);
    assert.match(text(all.at(-1)),/Boost +\/ +60%/);
    if (id==='checklist') assert.match(text(frames[7]),/Ready to play/);
    if (id==='scorekeeper') assert.match(text(frames[7]),/Away leads/);
    if (id==='delay') {
      assert.match(text(frames[0]),/QUARTER NOTE.*500.00 ms/);
      assert.match(text(frames[2]),/DOTTED EIGHTH NOTE.*375.00 ms/);
      assert.match(text(frames[5]),/502.09 ms.*119.5 BPM/);
      assert.deepEqual(frames[8],frames[0]);
    }
    if (id==='unicode') {
      assert.deepEqual(frames[1],frames[0]);
      assert.deepEqual(frames[3],frames[2]);
      assert.match(text(frames[0]),/Size 158 \/ 5.*Guitar/);
      assert.match(text(frames[2]),/Size 159 \/ 5.*Guitar/);
      assert.equal(frames[2][2*18],144);
      assert.equal(frames[2][4*80+2*20],130);
    }
    if (id==='values') {
      const lines=text(frames[0]).match(/.{40}/g).map(line=>line.trim());
      assert.deepEqual(lines.slice(0,12),['AbC abc','Hi abc','Match','Count 1 Size 11','-1.13','Exact',
        '-0.0001','0.3333','9999.9999','0.00','0.00','ABC|abc']);
      assert.deepEqual(frames[1],frames[0]);
      assert.match(text(frames[2]),/ABC ABC!.*Miss.*Count 2 Size 8.*2.25/);
      assert.match(text(frames[5]),/Count 5 Size 64/);
    }
    if (id==='forecast') {
      const inputs=[[2.7,4.3,5.1,6.3,7],[8.2],['bad'],[]];
      for (let count=1;count<=inputs.length;count++) {
        const clock=createTestClock();
        const data=inputs.slice(0,count).map((highs,i)=>({
          timezone:i===2?'Broken':'East',current:{temperature_2m:-4.25},daily:{temperature_2m_max:highs}
        }));
        const nativeGrid=Buffer.from(execFileSync(httpExe,[String(count),String(index+3),'9'],
          {input:data.map(x=>JSON.stringify(x)+'\n').join(''),encoding:'utf8'}),'hex');
        let call=0;
        const get=async spec=>{
          assert.ok(spec.includes('|@t,32,-1,0:timezone'));
          const highs=inputs[call++].slice(0,4);
          if (highs[0]==='bad') throw 0;
          return ['East','-4.3',String(highs.length),...highs.map(String),...Array(4-highs.length).fill(''),String(highs.length),'-4.2500'];
        };
        const result=await captureApp(ui=>module.runWithClock(ui,clock,get),{clock,cols:40,rows:15,mouse:false,
          steps:Array.from({length:count},()=>({key:'enter'}))});
        assertCleanCapture(result);
        assert.deepEqual(pack(result.frame),nativeGrid);
        if (count===3) assert.match(text(nativeGrid),/EAST.*-4.3.*-20.1 C.*Day 1 +8.2.*Unavailable/);
        if (count===4) assert.doesNotMatch(text(nativeGrid),/Day 1/);
      }
      console.log('Forecast frames matched through truncation, shrinking arrays, failed refresh and recovery');
    }
    if (id==='watch') {
      const grid=run([...open,'enter',1]).at(-1);
      const clock=createTestClock();
      const report=await captureApp(ui=>module.runWithClock(ui,clock,()=>Promise.reject(0)),
        {clock,cols:40,rows:15,mouse:false,steps:[{key:'enter'}]});
      assertCleanCapture(report);
      assert.deepEqual(pack(report.frame),grid);
      assert.match(text(grid),/Unavailable/);
      for (const [mode,value] of [[6,73],[7,-403],[8,0]]) {
        const endpoint='https://api.github.com/repos/lowtolerance/TAF|stargazers_count';
        const timer=createTestClock();
        const get=(spec,signal)=>{
          assert.equal(spec,endpoint);
          if (mode===8) return new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(0)));
          return value>0?Promise.resolve(value):Promise.reject(-value);
        };
        const steps=[{key:'enter'}];
        if (mode===8) steps.push({advance:12000});
        const result=await captureApp(ui=>module.runWithClock(ui,timer,get),
          {clock:timer,cols:40,rows:15,mouse:false,steps});
        assertCleanCapture(result);
        const nativeGrid=Buffer.from(execFileSync(httpExe,
          ['0',String(index+3),String(mode)],{encoding:'utf8'}),'hex');
        assert.deepEqual(pack(result.frame),nativeGrid);
        assert.match(text(nativeGrid),mode===6?/stars +73/:mode===7?/code +403/:/Unavailable/);
      }
      console.log('HTTPS success, HTTP 403 and deadline matched on desktop and native');
    }
    if (id==='tempo') {
      assert.match(text(frames[2]),/120 BPM/);
      await checkHTTP(dir,httpExe,index,module.runWithClock);
    }
    if (id==='reject') {
      assert.match(text(frames[1]),/42.*Settled/);
      assert.match(text(frames[2]),/91.*Settled/);
    }
    if (id==='delayed') {
      assert.match(text(frames[2]),/9/);
      assert.match(text(frames[3]),/2/);
      assert.match(text(frames[5]),/3/);
      const clock=createTestClock();
      const report=await captureApp(ui=>module.runWithClock(ui,clock),{clock,cols:40,rows:15,
        steps:[{advance:80},{key:'enter'},{advance:99}]});
      assert.match(text(pack(report.frame)),/9/);
      assert.equal(clock.pending,0);
    }
    if (id==='setlist') {
      // Neither the original deadline nor a previous mount may draw a frame.
      const reset=run([...open,'down','enter',800,'enter',300,'escape','enter',1200,'left'],3);
      assert.match(text(reset.at(-1)),/2 \/ 5.*1. Song 3/);
      assert.match(text(frames[0]),/2 \/ 5.*1. Song 3.*2. Song 7/);
      assert.match(text(frames[5]),/5 \/ 5.*5. Song 2/);
      assert.match(text(frames[8]),/Counting in/);
      assert.match(text(frames[9]),/4 \/ 5.*1. Song 7.*Play next/);
      assert.match(text(frames[15]),/0 \/ 5/);
      assert.doesNotMatch(text(frames[15]),/Song /);
    }
    if (id==='practice') assert.match(text(frames[2]),/9999.*At limit/);
    console.log(id,frames.length,'matching TAF and native frames, reset and A2 bypass passed');
  }
} finally { rmSync(dir,{recursive:true,force:true,maxRetries:5}); }
