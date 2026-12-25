import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../Setu.dc.html', import.meta.url), 'utf8');
const page = JSON.parse(html.match(/<script type="__bundler\/template">\n?([\s\S]*?)\s*<\/script>/)[1]);
const from = page.indexOf("const LS_KEY = 'setu.trips.v1'"), code = page.slice(from, page.indexOf('Object.assign(Component.prototype', from));
const { mergeTrips, seedAll, tripSig } = new Function('localStorage', 'location', 'navigator', code + '; return { mergeTrips, seedAll, tripSig };')({ getItem: () => null, setItem() {} }, { hash: '' }, {});

const trip = (id, destination) => ({ id, origin: 'Tokyo', destination, country: 'X', dep: null, ret: null, travellers: 1, model: null, bags: [{ label: 'A', kg: 20 }] });
const rule = (id, tripId, text = 'rule') => ({ id, tripId, group: 'entry', text, status: 'needs', accepted: true });
const set = (...trips) => ({ trips, rules: trips.map(t => rule('r' + t.id, t.id)), tripId: trips[0]?.id });
const base = (s, user = 'me') => ({ user, sigs: Object.fromEntries(s.trips.map(t => [t.id, tripSig(t, s.rules)])) });
const old = (...ids) => ({ trips: Object.fromEntries(ids.map(id => [id, { id }])), rules: Object.fromEntries(ids.map(id => ['r' + id, { id: 'r' + id }])) });
const names = m => m.trips.map(t => t.destination).sort();
const run = o => mergeTrips({ old: null, base: null, user: 'me', ...o });

test('an empty account takes your trips, but not the examples alone', () => {
  assert.equal(run({ local: seedAll(), cloud: { trips: [], rules: [] } }).upload, false);
  const mine = run({ local: set(trip('t1', 'Mine')), cloud: { trips: [], rules: [] } });
  assert.equal(mine.upload, true); assert.deepEqual(names(mine), ['Mine']);
});
test('a second device keeps its own trips next to the account\'s, without the examples', () => {
  const local = seedAll(); local.trips.push(trip('t1', 'Laptop')); local.rules.push(rule('x', 't1', 'my rule'));
  const m = run({ local, cloud: set(trip('c1', 'Phone')) });
  assert.deepEqual(names(m), ['Laptop', 'Phone']); assert.equal(m.upload, true);
  assert.ok(m.rules.some(r => r.text === 'my rule' && r.tripId === m.trips.find(t => t.destination === 'Laptop').id));
});
test('the same trip on both sides is not doubled', () => {
  const m = run({ local: set(trip('t1', 'Same')), cloud: set(trip('c1', 'Same')) });
  assert.equal(m.trips.length, 1); assert.equal(m.upload, false);
});
test('an edit made only here wins, one made only elsewhere is taken', () => {
  const was = set(trip('c1', 'Was'));
  const here = run({ local: set(trip('c1', 'Here')), cloud: was, old: old('c1'), base: base(was) });
  assert.deepEqual(names(here), ['Here']); assert.equal(here.upload, true); assert.equal(here.trips[0].id, 'c1'); assert.equal(here.rules[0].id, 'rc1');
  const there = run({ local: was, cloud: set(trip('c1', 'There')), old: old('c1'), base: base(was) });
  assert.deepEqual(names(there), ['There']); assert.equal(there.upload, false);
});
test('edited in both places keeps both', () => {
  const m = run({ local: set(trip('c1', 'Here')), cloud: set(trip('c1', 'There')), old: old('c1'), base: base(set(trip('c1', 'Was'))) });
  assert.deepEqual(names(m), ['Here (copy from this browser)', 'There']);
});
test('removed elsewhere: gone if unchanged here, kept if edited here', () => {
  const was = set(trip('c1', 'Was')), cloud = set(trip('c2', 'Other')), o = { cloud, old: old('c1', 'c2'), base: base(was) };
  assert.deepEqual(names(run({ ...o, local: was })), ['Other']);
  assert.deepEqual(names(run({ ...o, local: set(trip('c1', 'Edited')) })), ['Edited', 'Other']);
});
test('another account never receives this browser\'s trips', () => {
  const local = set(trip('t1', 'Private')), b = base(local, 'someone else');
  for (const cloud of [{ trips: [], rules: [] }, set(trip('c1', 'Theirs'))]) {
    const m = run({ local, cloud, base: b }); assert.equal(m.upload, false); assert.ok(!names(m).includes('Private'));
  }
});
test('the planner waits for the sign-in script and saves under one lock', () => {
  assert.match(page, /setInterval\(\(\) => \{ if \(connect\(\)/);
  assert.equal(page.split('oneTab(async').length - 1, 2);
});
test('opening an example lands on the account\'s version of that trip', () => {
  const local = seedAll(); local.tripId = 'ph';
  const cloud = set(trip('c1', 'Malvan'), { ...trip('c2', 'Philippines [city TBC]'), travellers: 2 });
  const m = run({ local, cloud }); assert.equal(m.tripId, 'c2'); assert.equal(m.trips.length, 2);
  assert.equal(run({ local: seedAll(), cloud, want: 'c2' }).tripId, 'c2');
});

const home = JSON.parse(readFileSync(new URL('../index.html', import.meta.url), 'utf8').match(/<script type="__bundler\/template">\n?([\s\S]*?)\s*<\/script>/)[1]);
const body = home.slice(home.indexOf('  longTrips(){'), home.indexOf('  async pullLongTrips('));
const SEED = seedAll().trips;
const list = (store, acct) => new Function('read', 'TRIPS_KEY', 'SEED', 'acct', `return ({ _acct: acct, ${body} }).longTrips();`)(k => store[k] ?? null, 'setu.trips.v1', SEED, acct);
test('Home lists the account\'s long trips, plus those only in this browser', () => {
  const acct = { user: 'me', ...set({ ...trip('c2', 'Philippines [city TBC]'), travellers: 2 }) };
  const fresh = list({}, acct);
  assert.deepEqual(fresh.trips.map(t => [t.id, t.travellers]), [['ph', 2]]); assert.equal(fresh.rules[0].tripId, 'ph');
  assert.deepEqual(names(list({ 'setu.trips.v1': set(trip('t1', 'Mine')) }, acct)), ['Mine', 'Philippines [city TBC]']);
  assert.deepEqual(names(list({ 'setu.trips.v1': set(trip('t1', 'Private')), 'setu.trips.synced.v1': { user: 'other' } }, acct)), ['Philippines [city TBC]']);
  assert.equal(list({}, null).trips.length, 5);
});
test('Home never touches the planner\'s id map', () => { assert.doesNotMatch(home, /setu\.pullTrips\(/); });
