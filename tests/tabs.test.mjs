import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

// Phase N2: Home · Explore · Eat · My Plan, driven through the delivered runtime.
const template = JSON.parse(fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8')
  .match(/<script type="__bundler\/template">([\s\S]*?)<\/script>/)[1]);
const script = new vm.Script(`${template.match(/<script type="text\/x-dc" data-dc-script="">([\s\S]*?)<\/script>/)[1]}\n;globalThis.__Component = Component;`);
function open(state = {}) {
  class DCLogic { setState(patch) { this.state = {...this.state, ...(typeof patch === 'function' ? patch(this.state) : patch)}; } }
  const context = vm.createContext({DCLogic, Date, Intl, URL, URLSearchParams, console, navigator:{},
    window:{scrollTo(){}, addEventListener(){}, removeEventListener(){}}, localStorage:{getItem(){ return null; }, setItem(){}},
    document:{getElementById(){ return null; }, hidden:false}, setInterval(){ return 1; }, clearInterval(){}, setTimeout(){ return 1; }, clearTimeout(){}});
  script.runInContext(context);
  const app = new context.__Component();
  app.setState({user:{id:'u', email:'u@example.com'}, cloud:true, hubs:[{id:'h', name:'Warabi', prefecture:'Saitama', themes:['camera'], lat:null, lng:null}], ...state});
  return {app, vals:() => app.renderVals()};
}
const active = v => ['home', 'explore', 'eat', 'plan'].filter(k => v['tab_' + k + '_cur'] === 'page');

test('each tab opens its screen in one tap, is marked current and has no Back button', () => {
  const {app, vals} = open();
  for (const [tab, screen] of [['explore', 'explore'], ['eat', 'food'], ['plan', 'plan'], ['home', 'home']]) {
    vals()['tab_' + tab]();
    assert.equal(app.state.screen, screen); assert.deepEqual(active(vals()), [tab]); assert.equal(vals().showBack, false);
  }
});

test('every deeper screen keeps a tab lit and can go back to a tab', () => {
  const lit = {map:'explore', hub:'explore', day:'explore', seat:'eat', place:'eat', review:'eat', trips:'plan', trip:'plan'};
  for (const [screen, tab] of Object.entries(lit)) {
    const {app, vals} = open({screen, from:'home', hubId:'h'});
    assert.deepEqual(active(vals()), [tab], screen);
    for (let i = 0; i < 4 && vals().showBack; i++) vals().back();
    assert.ok(['home', 'explore', 'food', 'plan'].includes(app.state.screen), screen);
  }
});

test('Back returns to the tab the screen was opened from', () => {
  for (const [from, label] of [['explore', 'Explore'], ['plan', 'My Plan'], ['home', 'Home']]) {
    const {app, vals} = open({screen:'hub', hubId:'h', from});
    assert.equal(vals().backLabel, label); vals().back(); assert.equal(app.state.screen, from);
  }
});

test('prefectures and hubs live on Explore; tapping Explore again returns to the top', () => {
  const {app, vals} = open({screen:'explore'});
  assert.equal(vals().exHubsOn, true);
  vals().homePrefectures[0].go(); vals().hubCards[0].go();
  assert.equal(app.state.screen, 'hub'); vals().back();
  assert.equal(app.state.screen, 'explore'); assert.equal(vals().homeInPrefecture, true);
  vals().tab_explore(); assert.equal(vals().homeAtPrefectures, true);
  vals().tab_home(); assert.equal(vals().exHubsOn, false);
});

test('a theme picked on Explore does not keep filtering Home', () => {
  const {app, vals} = open({screen:'explore'});
  vals().themeChips.find(c => /camera/i.test(c.label)).go();
  assert.equal(vals().hmNowOn, true, 'near-you list for the chosen theme');
  vals().tab_home(); assert.equal(app.state.theme, 'all');
});

test('switching tabs keeps an unsaved day draft', () => {
  const od = {id:null, date:'2026-12-26', stops:[], hubId:'h', status:'planned', rainy:false};
  const {app, vals} = open({screen:'plan', od});
  vals().tab_eat(); vals().tab_plan();
  assert.equal(app.state.od, od); assert.equal(vals().odOn, true);
});

test('a guest sees day-trip ideas and why Explore has no areas', () => {
  const {vals} = open({user:null, cloud:false, guest:true, hubs:[], screen:'explore'});
  assert.equal(vals().exNoHubs, true); assert.match(vals().exNoHubsTxt, /signed in/); assert.equal(vals().exIdeasOn, true);
});

test('trips and tools stay reachable', () => {
  const plan = template.slice(template.indexOf('<!-- MY PLAN'), template.indexOf('<!-- DAY TRIP -->'));
  for (const x of ['goTrips', 'hasMine', 'trip-library.html', 'trip-session.html']) assert.ok(plan.includes(x), x);
  for (const x of ['openResearchImport', 'openResearchCloud', 'openNextPlaces', 'menuLinks']) assert.ok(template.includes(x), x);
  const {vals} = open({br:{i:0, paused:true, filter:'all', busy:false}});
  assert.equal(vals().tabsOn, false, 'Browse is full screen');
});
