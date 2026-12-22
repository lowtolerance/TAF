"""Run from repo root with Python Playwright and Chromium. Synthetic loopback only."""
import os
import shutil
import subprocess
from playwright.sync_api import sync_playwright

SERVER = """
import {startServer} from './src/dev/server.js';
import {resolve} from 'node:path';
const entry=resolve('scripts/latency-app.mjs');
const server=await startServer({watch:false,port:0,apps:[
  {entry,name:'Timing',path:'latency-app.mjs',icon:'code',exportName:'default'}
]});
console.log(server.url);
"""
PROBE = """async size => {
  const canvas = document.querySelector('#screen');
  const select = document.querySelector('#size');
  select.add(new Option('Benchmark',size));
  select.value=size;
  select.dispatchEvent(new Event('change'));
  const wait = async predicate => {
    const until = performance.now()+4000;
    while (!predicate()) {
      if (performance.now()>until) throw Error('Missing matching update for '+size);
      await new Promise(requestAnimationFrame);
    }
  };
  const matches = n => canvas.textContent.startsWith('Keys '+n+' / '+size+'\\n');
  await wait(()=>matches(0));
  const press = key => canvas.dispatchEvent(new KeyboardEvent('keydown',
    {key,code:key==='a'?'KeyA':key,bubbles:true,cancelable:true}));
  async function measure(key) {
    await new Promise(r=>setTimeout(r,600));
    const times=[];
    for(let n=1;n<=100;n++){
      const start=performance.now();
      press(key);
      await wait(()=>matches(n));
      times.push(performance.now()-start);
    }
    const burst=performance.now();
    for(let i=0;i<128;i++) press(key);
    await wait(()=>matches(228));
    const elapsed=performance.now()-burst;
    const first=times[0];
    times.sort((a,b)=>a-b);
    return [first,times[49],times[94],times[99],elapsed];
  }
  const field=await measure('a');
  press('Tab');
  await wait(()=>matches(0));
  return {field, navigation:await measure('ArrowDown')};
}"""
server = subprocess.Popen(['node','--input-type=module','-e',SERVER],
                          stdout=subprocess.PIPE, text=True)
try:
    url = server.stdout.readline().strip()
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH') or shutil.which('chromium'))
        print(browser.version, 'ms: first p50 p95 max burst128', flush=True)
        for size in ['80x24','132x43','160x50']:
            page = browser.new_page(viewport={'width':1920,'height':1080})
            page.goto(url)
            page.locator("#screen").filter(has_text="Keys 0").wait_for(state="attached", timeout=6000)
            for scenario, times in page.evaluate(PROBE,size).items():
                print(size, scenario, *[round(x,1) for x in times], flush=True)
            page.close()
        browser.close()
finally:
    server.terminate()
    server.wait()
