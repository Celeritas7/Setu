import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const html=readFileSync(new URL('../trip-library.html',import.meta.url),'utf8');
const home=readFileSync(new URL('../index.html',import.meta.url),'utf8');
const prompt=readFileSync(new URL('../prompt-library.html',import.meta.url),'utf8');
const catalog=JSON.parse(html.match(/<script type="application\/json" id="catalog">([\s\S]*?)<\/script>/)[1]);

test('catalog retains eight destination groups and 15 unique valid budgeted versions',()=>{
  assert.equal(catalog.length,8);
  const ids=new Set();
  for(const group of catalog){
    assert.equal(new URL(group.source).protocol,'https:');
    for(const p of group.plans){
      assert.ok(!ids.has(p.id));ids.add(p.id);
      assert.ok(Number.isSafeInteger(p.days)&&p.days>=1);
      assert.equal(p.itinerary.length,p.days);
      assert.ok(p.itinerary.every(s=>typeof s==='string'&&s.trim()));
      assert.deepEqual(Object.keys(p.budget),['transport','lodging','food','extras']);
      assert.ok(Object.values(p.budget).every(x=>Number.isSafeInteger(x)&&x>=0));
      assert.equal(p.total,Object.values(p.budget).reduce((a,b)=>a+b,0));
      if(p.days===1)assert.equal(p.budget.lodging,0);
    }
  }
  assert.equal(ids.size,15);
  assert.deepEqual(catalog[0].plans.map(p=>p.total),[10500,16600,23500]);
});
test('actual bundled navigation insertion preserves prompt links and adds both library entry points',()=>{
  const original=JSON.parse(home.match(/<script type="__bundler\/template">([\s\S]*?)<\/script>/)[1]);
  const code=home.slice(home.indexOf('    const promptMenuSlot ='),home.indexOf('    // Nested page bundles'));
  assert.ok(code.includes('promptHomeSlot'));
  const sandbox={template:original};
  vm.runInNewContext(code,sandbox);
  assert.equal((sandbox.template.match(/href="trip-library\.html"/g)||[]).length,2);
  assert.equal((sandbox.template.match(/href="prompt-library\.html"/g)||[]).length,2);
  assert.match(prompt,/href="trip-library\.html"/);
  const stripped=sandbox.template.replace(/<a href="(?:trip-library|prompt-library)\.html"[^>]*>[\s\S]*?<\/a>\n/g,'');
  assert.equal(stripped,original);
});
test('library labels budget and saving limitations and script parses',()=>{
  assert.match(html,/planning estimates in JPY per adult/);
  assert.match(html,/not checked live/);
  assert.match(html,/browser only, not synced/);
  assert.match(html,/setu\.trip-library\.saved\.v1/);
  const script=html.match(/<script>\n([\s\S]*?)<\/script>/)[1];
  assert.doesNotThrow(()=>new vm.Script(script));
});
