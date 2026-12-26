import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

// Phase E4: the way home on a day trip. Runs the rules from the delivered page.
const page = JSON.parse(fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8').match(/<script type="__bundler\/template">([\s\S]*?)<\/script>/)[1]);
const rules = page.slice(page.indexOf('const BACK_STALE'), page.indexOf('const read = (k, f)'));
const { backCheck, backView } = new Function(`const DAY = 86400000;
  const pd = k => { const p = k.split('-').map(Number); return new Date(p[0], p[1]-1, p[2]); };
  const fmtS = d => d.toLocaleDateString('en-GB', { weekday:'short', day:'numeric', month:'short' });
  const clock = m => String(Math.floor(m/60)).padStart(2,'0') + ':' + String(m % 60).padStart(2,'0');
  ${rules}; return { backCheck, backView };`)();
const T = '2026-12-26', SAT = '2027-01-09', MON = '2027-01-11', src = 'https://operator.example/timetable';
const leg = (x = {}) => ({ status:'runs', from:'Otaki', prev:'19:10', last:'20:25', days:'daily', src, checked:T, ...x });
const back = (x = {}) => ({ main:'train', train:leg(), bus:null, taxi:null, walk_min:15, ...x });

test('aims for the second-to-last departure, not the last', () => {
  const v = backView(back(), SAT, T);
  assert.equal(v.head, 'Leave by 18:50'); assert.match(v.sub, /second-to-last train at 19:10/); assert.equal(v.ready, true);
  assert.equal(backView(back({ walk_min:null }), SAT, T).head, 'Be at Otaki by 19:05');
  const only = backView(back({ train:leg({ prev:null }) }), SAT, T);
  assert.equal(only.head, 'Last train 20:25'); assert.equal(only.leaveBy, null); assert.equal(only.ready, false);
});
test('nothing is shown as a time without a source and a check date', () => {
  for (const bad of [{ src:'' }, { src:'javascript:alert(1)' }, { checked:'' }, { checked:'2026-02-31' }]) {
    const v = backView(back({ train:leg(bad) }), SAT, T);
    assert.equal(v.head, 'Not checked yet'); assert.equal(v.rows[0].v, 'Not checked'); assert.equal(v.rows[0].src, '');
  }
  for (const empty of [null, undefined, {}, 'x', []]) assert.equal(backView(empty, '', T).head, 'Not checked yet');
  assert.equal(backView({ taxi:{ phone:'0470-00-0000', fare_yen:6000 } }, SAT, T).rows[2].v, 'Fare not checked');
});
test('a suspended train is loud and the other way takes over', () => {
  const v = backView(back({ train:{ status:'suspended', from:'Otaki', src, checked:T }, bus:leg({ from:'Bus stop', prev:'17:00', last:'18:00' }) }), SAT, T);
  assert.equal(v.head, 'Leave by 16:40'); assert.match(v.warn[0], /suspended/); assert.match(v.sub, /isn’t running, so this uses the bus/); assert.equal(v.ready, false);
  assert.match(v.rows[3].v, /No backup yet/);
  assert.equal(backView(back({ train:{ status:'suspended', src, checked:T } }), SAT, T).head, 'No way back confirmed');
});
test('warns when times are old or for the wrong day', () => {
  assert.match(backView(back({ train:leg({ checked:'2026-10-26' }) }), SAT, T).warn[0], /61 days ago/);
  assert.equal(backView(back({ train:leg({ checked:'2026-10-27' }) }), SAT, T).warn.length, 0);
  assert.match(backView(back({ train:leg({ days:'weekday' }) }), SAT, T).warn[0], /weekend/);
  assert.match(backView(back({ train:leg({ days:'holiday' }) }), MON, T).warn[0], /weekday/);
  assert.equal(backView(back({ train:leg({ days:'weekday' }) }), MON, T).warn.length, 0);
});
test('departures after midnight belong to the same evening', () => {
  assert.equal(backView(back({ train:leg({ prev:'23:50', last:'00:12' }) }), SAT, T).head, 'Leave by 23:30');
  assert.equal(backView(back({ train:leg({ prev:'00:05', last:'00:30' }) }), SAT, T).head, 'Leave by 23:45');
  assert.ok(backCheck({ train:leg({ prev:'23:50', last:'00:12' }) }, T).value);
});
test('saving asks for the company\'s page and a date, and keeps an empty form empty', () => {
  assert.equal(backCheck({ train:{ status:'runs' }, bus:{ status:'runs' } }, T).value, null);
  const err = (x, re) => assert.match(backCheck({ train:leg(x) }, T).err || '', re);
  err({ src:'' }, /add the link/); err({ checked:'2026-12-27' }, /not in the future/); err({ prev:'20:25' }, /before the last/); err({ last:'' }, /add the last/); err({ from:' ' }, /station or stop/);
  for (const u of ['https://www.google.com/maps/dir/a/b', 'https://maps.app.goo.gl/x', 'https://maps.google.co.jp/x', 'https://maps.apple.com/x']) err({ src:u }, /company’s own page/);
  assert.match(backCheck({ taxi:{ fare:'6000' } }, T).err, /Taxi fare: add the link/);
  assert.match(backCheck({ taxi:{ phone:'call me' } }, T).err, /phone/);
  const ok = backCheck({ main:'bus', walk:'10', train:leg({ prev:'' }), bus:{ status:'runs' }, taxi:{ phone:'0470-00-0000' } }, T).value;
  assert.deepEqual([ok.main, ok.walk_min, ok.train.prev, ok.bus, ok.taxi.phone, ok.taxi.fare_yen], ['bus', 10, null, null, '0470-00-0000', null]);
});
test('the backup is the other way, then the taxi', () => {
  const v = backView(back({ bus:leg({ from:'Stop' }), taxi:{ phone:'0470-00-0000' } }), SAT, T);
  assert.equal(v.rows[3].v, 'If you miss it: the bus, then the taxi');
});

function app(rows, stored = {}) {
  const code = page.match(/<script type="text\/x-dc" data-dc-script="">([\s\S]*?)<\/script>/)[1];
  class DCLogic { setState(p, done) { this.state = { ...this.state, ...(typeof p === 'function' ? p(this.state) : p) }; if (done) done(); } }
  const saved = [], query = data => { const q = { then: (ok, no) => Promise.resolve({ data, error:null }).then(ok, no) }; for (const k of ['select', 'is', 'eq', 'order', 'limit']) q[k] = () => q; return q; };
  const window = { scrollTo() {}, addEventListener() {}, removeEventListener() {}, setu:{ sb:{ from:t => query(t === 'setu_day_trips' ? rows : []) }, save:async (...a) => { saved.push(a); if (app.fail) throw app.fail; return {}; } } };
  const context = vm.createContext({ DCLogic, Date, Intl, URL, URLSearchParams, console, navigator:{}, window, document:{ getElementById:() => null, hidden:false },
    localStorage:{ getItem:k => stored[k] ?? null, setItem(k, v) { stored[k] = v; } }, setInterval:() => 1, clearInterval() {}, setTimeout:() => 1, clearTimeout() {} });
  vm.runInContext(`${code}\n;globalThis.__C = Component;`, context);
  const c = new context.__C(); c.setState({ user:{ id:'u' }, cloud:true, screen:'day', spotId:'kamakura' }); c.geocodeMissing = () => {}; c.locateQuiet = () => {};
  return { c, saved, stored };
}
const row = x => ({ id:'d1', rev:4, name:'Kamakura', place_id:'kamakura', date:SAT, created_at:T, ...x });
const form = () => ({ spotId:'kamakura', main:'train', train:leg(), bus:{ status:'runs' }, taxi:{}, walk:'15' });

test('signed in: day trips load with their way home', async () => {
  const { c } = app([row({ getting_back:back() })]); await c.pullCloud();
  assert.equal(c.state.cloudErr, ''); assert.equal(c.renderVals().gbHead, 'Leave by 18:50');
});
test('signed in: saving sends only the way home, with the trip\'s revision', async () => {
  const { c, saved } = app([row({ getting_back:null })]); await c.pullCloud(); c.setState({ bk:form() }); await c.saveBack();
  assert.deepEqual([saved[0][0], saved[0][1], Object.keys(saved[0][2]), saved[0][3]], ['setu_day_trips', 'd1', ['getting_back'], 4]); assert.equal(c.state.bk, null);
});
test('without the database column the times stay in this browser, per account', async () => {
  const { c, stored } = app([row()]); await c.pullCloud(); c.setState({ bk:form() });
  app.fail = Object.assign(new Error('no column'), { code:'PGRST204' }); try { await c.saveBack(); } finally { app.fail = null; }
  assert.equal(c.renderVals().gbHead, 'Leave by 18:50'); assert.match(c.renderVals().gbNote, /this browser only/); assert.deepEqual(Object.keys(JSON.parse(stored['setu.back.v1'])), ['u|kamakura']);
});
test('a failed save keeps what was typed', async () => {
  const { c } = app([row()]); await c.pullCloud(); c.setState({ bk:form() });
  app.fail = Object.assign(new Error('x'), { code:'40001', stale:true }); try { await c.saveBack(); } finally { app.fail = null; }
  assert.match(c.state.bk.err, /another device/); assert.equal(c.state.bk.train.last, '20:25');
});
