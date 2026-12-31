import { createRequire } from 'node:module';
import { writeFileSync, appendFileSync } from 'node:fs';
const { chromium } = createRequire(process.cwd() + '/')('playwright');
const b = await chromium.launch(),
  c = await b.newContext({ viewport: { width: 1280, height: 800 } }),
  p = await c.newPage();
p.on('pageerror', e => console.log('ERR', e.message));
await p.goto('file://' + process.cwd() + '/hbrec.html');
await p.waitForTimeout(2500);
await p.locator('canvas').first().focus();
const tap = async (k, ms = 60) => {
  await p.keyboard.down(k);
  await p.waitForTimeout(ms);
  await p.keyboard.up(k);
};
for (let i = 0; i < 7; i++) {
  await tap('z');
  await p.waitForTimeout(700);
}
await p.evaluate(() => {
  rec = true;
});
await p.keyboard.down('ArrowRight');
const t = Date.now();
let n = 0;
while (Date.now() - t < 22000) {
  await p.waitForTimeout(650);
  await tap('z', n++ % 3 ? 260 : 120);
  if (n % 9 === 0) await tap('x');
}
await p.keyboard.up('ArrowRight');
await p.evaluate(() => {
  rec = false;
});
const N = await p.evaluate(() => FR.length);
writeFileSync('ops.jsonl', '');
writeFileSync('px565', '');
const b64 = f =>
  `(async()=>{const b=new Blob(${f});return await new Promise(r=>{const q=new FileReader();q.onload=()=>r(q.result.split(',')[1]);q.readAsDataURL(b)})})()`;
for (let i = 0; i < N; i += 20) {
  appendFileSync(
    'ops.jsonl',
    await p.evaluate(
      i =>
        FR.slice(i, i + 20)
          .map(f => JSON.stringify([f.w, f.h, f.ops]))
          .join('\n') + '\n',
      i,
    ),
  );
  appendFileSync('px565', Buffer.from(await p.evaluate(b64(`FR.slice(${i},${i + 20}).map(f=>f.px)`)), 'base64'));
}
const as = await p.evaluate(() => AS.map(a => [a.w, a.h]));
for (let i = 0; i < as.length; i++) writeFileSync('asset' + i, Buffer.from(await p.evaluate(b64(`[AS[${i}].b]`)), 'base64'));
writeFileSync('assets.json', JSON.stringify(as));
console.log(N, 'frames', as.length, 'assets', JSON.stringify(as));
await b.close();
