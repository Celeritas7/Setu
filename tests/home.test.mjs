import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

// Phase N3: the simpler Home, driven through the delivered runtime.
const template = JSON.parse(fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8')
  .match(/<script type="__bundler\/template">([\s\S]*?)<\/script>/)[1]);
const script = new vm.Script(`${template.match(/<script type="text\/x-dc" data-dc-script="">([\s\S]*?)<\/script>/)[1]}\n;globalThis.__Component = Component;`);
const day = n => { const d = new Date(); d.setDate(d.getDate() + n); return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-'); };
const outing = (n, extra = {}) => ({id:'o' + n, rev:1, date:day(n), hubId:'h', title:'Warabi', stops:[], rainy:false, status:'planned', ...extra});
function open(state = {}, indexedDB) {
  class DCLogic { setState(patch) { this.state = {...this.state, ...(typeof patch === 'function' ? patch(this.state) : patch)}; } }
  const context = vm.createContext({DCLogic, Date, Intl, URL, URLSearchParams, console, navigator:{},
    window:{indexedDB, scrollTo(){}, addEventListener(){}, removeEventListener(){}}, localStorage:{getItem(){ return null; }, setItem(){}},
    document:{getElementById(){ return null; }, hidden:false}, setInterval(){ return 1; }, clearInterval(){}, setTimeout(){ return 1; }, clearTimeout(){}});
  script.runInContext(context);
  const app = new context.__Component();
  app.setState({user:{id:'u', email:'u@example.com'}, cloud:true, hubs:[{id:'h', name:'Warabi', prefecture:'Saitama', themes:[], lat:null, lng:null}], ...state});
  return {app, vals:() => app.renderVals()};
}

test('Continue planning opens the next planned day itself', () => {
  const {app, vals} = open({outings:[outing(-2), outing(3), outing(9)]});
  assert.equal(vals().hmPlanKick, 'Continue planning'); assert.match(vals().hmPlanTitle, /Warabi/); assert.match(vals().hmPlanSub, /1 more planned/);
  vals().hmPlanGo();
  assert.equal(app.state.screen, 'plan'); assert.equal(app.state.od.id, 'o3');
});

test('a nearer dated day trip is offered first, for guests too', () => {
  const days = [{id:'d', spotId:'kamakura', date:day(1), notes:''}];
  const {app, vals} = open({outings:[outing(3)], days});
  assert.match(vals().hmPlanTitle, /Tomorrow · Kamakura/); vals().hmPlanGo();
  assert.equal(app.state.screen, 'day'); assert.equal(app.state.spotId, 'kamakura');
  const guest = open({user:null, cloud:false, guest:true, hubs:[], days});
  assert.equal(guest.vals().hmPlanOn, true); assert.equal(guest.vals().hmStartOn, false);
});

test('an unsaved day comes first and no Home button replaces it', () => {
  const od = {id:null, date:day(2), hubId:'h', stops:[{t:'food', id:'x'}], status:'planned', rainy:false};
  const {app, vals} = open({od, outings:[outing(1)]});
  assert.equal(vals().hmPlanKick, 'Unsaved day');
  for (const button of ['hmPlanGo', 'hmPlanDay']) { app.setState({screen:'home'}); vals()[button](); assert.equal(app.state.od, od); assert.equal(app.state.screen, 'plan'); }
  const saved = open({od:{...od, id:'o5'}, outings:[outing(1)]}); saved.vals().hmPlanGo();
  assert.equal(saved.app.state.od.id, 'o5', 'edits to an open saved day are kept');
});

test('a new user gets Start here; it never flashes while places are loading', () => {
  const {app, vals} = open({hubs:[]});
  assert.equal(vals().hmStartOn, true); assert.equal(vals().hmPlanOn, false);
  for (const [i, screen] of ['explore', 'food', 'plan'].entries()) { app.setState({screen:'home'}); vals().hmSteps[i].go(); assert.equal(app.state.screen, screen); }
  assert.equal(open({cloud:false}).vals().hmStartOn, false);
  assert.equal(open({user:undefined, cloud:false}).vals().hmStartOn, false);
});

test('a failed load says so instead of looking empty', () => {
  const {vals} = open({cloud:false, cloudErr:'offline'});
  assert.equal(vals().hmErrOn, true); assert.equal(vals().hmStartOn, false);
});

test('Home shows only its own blocks; tools are in ☰ with plain names', () => {
  const home = template.slice(template.indexOf('<!-- HOME -->'), template.indexOf('<!-- SEATING FINDER'));
  const menu = template.slice(template.indexOf('{{ menuOpen }}'), template.indexOf('<!-- HOME -->'));
  for (const x of ['openResearchImport', 'openResearchCloud', 'openNextPlaces', 'prompt-library.html']) { assert.ok(!home.includes(x), x); assert.ok(menu.includes(x), x); }
  for (const x of ['Import research', 'Research cloud', 'What’s next nearby', 'Prompt library']) assert.ok(menu.includes(x), x);
  assert.equal(home.split('class="hm-tile"').length - 1, 4);
});

const database = record => {
  const calls = {opened:0};
  return {calls, idb:{databases:async () => record === undefined ? [] : [{name:'setu-trip-sessions-v1'}], open(){ calls.opened++; const q = {}; queueMicrotask(() => { q.result = {close(){}, transaction:(n, mode) => { assert.equal(mode, 'readonly');
    return {objectStore:() => ({get(){ const g = {}; queueMicrotask(() => { g.result = record; g.onsuccess(); }); return g; }})}; }}; q.onsuccess(); }); return q; }}};
};
test('an active trip on this device is shown; finished or missing ones are not', async () => {
  const run = async record => { const d = database(record), x = open({}, d.idb); await x.app.readActiveTrip(); return {...x, ...d}; };
  const on = await run({id:'trips', payload:[{state:'finished', stops:[{name:'Old'}]}, {state:'active', stops:[{name:'A'}, {name:'Hikawa Shrine'}]}]});
  assert.equal(on.vals().hmTripOn, true); assert.equal(on.vals().hmTripName, 'Hikawa Shrine');
  assert.equal((await run({id:'trips', payload:[{state:'finished', stops:[{name:'Old'}]}]})).vals().hmTripOn, false);
  const none = await run(undefined); assert.equal(none.vals().hmTripOn, false); assert.equal(none.calls.opened, 0, 'never creates the database');
});

test('the menu covers the whole screen and locks the page behind it', () => {
  assert.match(template, /\.setu-menu\{position:fixed;inset:0;[^}]*overflow-y:auto/);
  assert.match(template, /html\.setu-lock\{overflow:hidden\}/);
  const {app, vals} = open();
  app.syncMenuLock(); // no classList in this fake document: must not throw
  const lock = app.constructor.prototype.syncMenuLock.toString();
  assert.match(lock, /setu-lock/); assert.match(app.constructor.prototype.componentDidUpdate.toString(), /syncMenuLock/);
  vals().toggleMenu(); assert.equal(vals().menuOpen, true);
  vals().tab_eat(); assert.equal(vals().menuOpen, false);
});
