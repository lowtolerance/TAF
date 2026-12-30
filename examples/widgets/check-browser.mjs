// Use the same self-contained page delivered to users. No remote requests.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {widgets} from './catalog.mjs';
import {readFileSync} from 'node:fs';

const driver = createRequire(new URL('out/driver/package.json', import.meta.url));
const {chromium, webkit} = driver(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const browser = process.env.WEBKIT_PATH ? await webkit.launch({executablePath:process.env.WEBKIT_PATH})
  : await chromium.launch(process.env.CHROME_PATH ? {executablePath:process.env.CHROME_PATH} : {channel:'chrome'});
const page = await browser.newPage({viewport:{width:1366,height:800}});
const errors = [], external = [];
page.on('pageerror', e => errors.push(e.message));
page.on('request', r => { if (!r.url().startsWith('file:')) external.push(r.url()); });
page.setDefaultTimeout(7000);
const screen = () => page.locator('#terminal').textContent();
try {
  await page.goto(new URL('out/TAF-Widgets.html',import.meta.url).href + '#gain-meter');
  await page.context().setOffline(true);
  await page.locator('#terminal div').first().waitFor();
  assert.match(await screen(), /65%/);
  await page.click('#keys [aria-label="right"]');
  await page.waitForFunction(() => document.querySelector('#terminal').textContent.includes('70%'));
  const bounds = await page.locator('#terminal').boundingBox();
  await page.mouse.click(bounds.x+bounds.width/2,bounds.y+bounds.height*9.5/15);
  await page.waitForFunction(() => document.querySelector('#terminal').textContent.includes('MUTED'));
  await page.fill('#query','meter');
  assert.equal(await page.locator('nav a[href="#gain-meter"]').count(),1);
  await page.fill('#query','');
  for (const target of ['desktop','portable','all']) {
    await page.click('[data-target='+target+']');
    assert.equal(await page.locator('nav a').count(),widgets.filter(w=>target==='all'||w.target===target).length);
  }
  const docs = readFileSync(new URL('README.md',import.meta.url),'utf8');
  for (const w of widgets) {
    await page.click('nav a[href="#'+w.id+'"]');
    await page.waitForFunction(id => document.querySelector('#filename').textContent===id+'.jsx',w.id);
    await page.waitForFunction(() => document.querySelector('#terminal').textContent.trim().length > 0);
    assert.ok(docs.includes('](#'+w.anchor+')'));
    assert.equal(await page.textContent('#code'),w.component ?? w.source);
    if (w.symbol) {
      await page.click('[data-key=usage]');
      assert.equal(await page.textContent('#code'), w.usage);
    }
    await page.click('[data-key=source]');
    const url = await page.getAttribute('#download','href');
    assert.equal(decodeURIComponent(url.slice(url.indexOf(',')+1)),w.source);
    assert.equal(await page.textContent('#code'),w.source);
    const before = await screen();
    await page.locator('#terminal').focus();
    for (const key of w.keys) {
      const special = {up:'ArrowUp',down:'ArrowDown',left:'ArrowLeft',right:'ArrowRight',
                       tab:'Tab',enter:'Enter',space:'Space'};
      await page.keyboard.press(special[key] || key);
    }
    await page.waitForFunction(text=>document.querySelector('#terminal').textContent!==text,before);
    await page.click('#reset');
    await page.waitForFunction(text=>document.querySelector('#terminal').textContent===text,before);
  }
  for (const width of [1024,768,390,320]) {
    await page.setViewportSize({width,height:820});
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth), 'overflow at '+width);
  }
  await page.click('#browse');
  await page.click('nav a[href="#filter-list"]');
  await page.fill('#type','fm');
  await page.click('#send');
  await page.waitForFunction(()=>document.querySelector('#terminal').textContent.includes('3/6'));
  await page.evaluate(()=>{
    Object.defineProperty(navigator,'clipboard',{value:{writeText:async value=>window.copied=value}});
  });
  await page.click('#share');
  assert.match(await page.evaluate(()=>window.copied), /github\.com\/lowtolerance\/TAF\/blob\/.+\/examples\/widgets\/README.md#filtered-list$/);
  await page.click('#copy');
  assert.equal(await page.evaluate(()=>window.copied),widgets.find(w=>w.id==='filter-list').component);
  await page.click('#package summary');
  await page.click('#package button');
  assert.equal(await page.evaluate(()=>window.copied), "import { FilterList } from 'taf-widget-kit/filter-list';");
  assert.deepEqual(errors,[]);
  assert.deepEqual(external,[]);
  console.log('Offline browser passed all demos, keyboard, pointer, copy, links, downloads and four layout widths');
} finally { await browser.close(); }
