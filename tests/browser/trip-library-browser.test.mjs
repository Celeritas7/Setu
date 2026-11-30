import assert from 'node:assert/strict';
import test,{before,after} from 'node:test';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {chromium} from 'playwright-core';
import {verifiedChrome} from '../helpers/research-browser-binary.mjs';

const key='setu.trip-library.saved.v1';
let browser,server,origin;
before(async()=>{
  const body=await readFile(new URL('../../trip-library.html',import.meta.url));
  server=createServer((req,res)=>{
    if(req.url==='/Setu/trip-library.html'){res.writeHead(200,{'content-type':'text/html; charset=utf-8','cache-control':'no-store','content-security-policy':"connect-src 'none'; object-src 'none'; frame-src 'none'"});res.end(body);}
    else if(req.url==='/Setu/icons/icon-192.png'){res.writeHead(204);res.end();}
    else{res.writeHead(404);res.end();}
  });
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
  origin='http://127.0.0.1:'+server.address().port;
  browser=await chromium.launch({executablePath:await verifiedChrome(),headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
},{timeout:60000});
after(async()=>{await browser?.close();if(server?.listening){const done=new Promise(resolve=>server.close(resolve));server.closeAllConnections();await done;}});
async function fixture(t,width=390){
  const context=await browser.newContext({viewport:{width,height:844},serviceWorkers:'block'});
  const errors=[],external=[];
  context.on('page',p=>p.on('pageerror',e=>errors.push(e.message)));
  await context.route('**/*',r=>{if(new URL(r.request().url()).origin!==origin){external.push(r.request().url());return r.abort();}return r.continue();});
  t.after(async()=>{await context.close();assert.deepEqual(errors,[]);assert.deepEqual(external,[]);});
  async function open(){const page=await context.newPage();await page.goto(origin+'/Setu/trip-library.html');await page.locator('#count').waitFor();return page;}
  return {context,open,page:await open()};
}
test('search, duration, budget, page navigation and reset use actual library',async t=>{
  const {page}=await fixture(t);
  assert.match(await page.locator('#count').innerText(),/15 trip versions across 8 destinations/);
  assert.equal(await page.locator('#results .group').count(),5);
  await page.locator('#next').click();assert.equal(await page.locator('#results .group').count(),3);
  await page.locator('#query').fill('箱根');assert.equal(await page.locator('#results .group').count(),2);
  await page.locator('#query').fill('Hakone');
  await page.locator('#duration').selectOption('2');
  assert.equal(await page.locator('.plan').count(),1);
  assert.match(await page.locator('.plan').innerText(),/¥16,600/);
  await page.locator('#budget').selectOption('15000');assert.equal(await page.locator('.plan').count(),0);
  await page.locator('#reset').click();assert.match(await page.locator('#count').innerText(),/15 trip versions/);
});
test('saved selections persist and another tab refreshes; newer catalog IDs survive',async t=>{
  const {page,open}=await fixture(t);
  await page.evaluate(key=>localStorage.setItem(key,JSON.stringify(['future-plan','hakone-1d'])),key);
  await page.reload();
  assert.equal(await page.locator('#save-hakone-1d').getAttribute('aria-pressed'),'true');
  const other=await open();
  await page.locator('#save-hakone-2d').click();
  await other.waitForFunction(()=>document.getElementById('save-hakone-2d').getAttribute('aria-pressed')==='true');
  await other.locator('#save-hakone-1d').click();
  await page.waitForFunction(()=>document.getElementById('save-hakone-1d').getAttribute('aria-pressed')==='false');
  assert.deepEqual(await page.evaluate(key=>JSON.parse(localStorage.getItem(key)),key),['future-plan','hakone-2d']);
  await page.locator('#saved-only').check();assert.equal(await page.locator('.plan').count(),1);
  await page.reload();assert.equal(await page.locator('#save-hakone-2d').getAttribute('aria-pressed'),'true');
});
test('malformed stored data stays unchanged and saving is disabled',async t=>{
  const {page}=await fixture(t);
  await page.evaluate(key=>localStorage.setItem(key,'broken JSON'),key);
  await page.reload();assert.equal(await page.locator('#save-hakone-1d').isDisabled(),true);
  assert.match(await page.locator('#status').innerText(),/saving disabled/);
  assert.equal(await page.evaluate(key=>localStorage.getItem(key),key),'broken JSON');
});
for(const width of [320,390,768,1280])test('library fits '+width+'px viewport',async t=>{
  const {page}=await fixture(t,width);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
});
