import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

// Phase N1: the login screen, driven through the delivered runtime with a fake window.setu.
const template = JSON.parse(fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8')
  .match(/<script type="__bundler\/template">([\s\S]*?)<\/script>/)[1]);
const runtime = template.match(/<script type="text\/x-dc" data-dc-script="">([\s\S]*?)<\/script>/)[1];
const script = new vm.Script(`${runtime}\n;globalThis.__Component = Component;`);

function open({href = 'https://setu.test/', saved = {}, signIn = async () => ({error:null}), signOut = async () => ({error:null}), online = true} = {}) {
  const storage = new Map(Object.entries(saved)), calls = {google:0, out:0, replaced:[]};
  class DCLogic { setState(patch) { this.state = {...this.state, ...(typeof patch === 'function' ? patch(this.state) : patch)}; } }
  const url = new URL(href);
  const window = {scrollTo(){}, addEventListener(){}, removeEventListener(){}, location:url, history:{replaceState:(a, b, to) => calls.replaced.push(to)},
    setu:{signInGoogle(){ calls.google++; return signIn(); }, signOut(){ calls.out++; return signOut(); }}};
  const context = vm.createContext({DCLogic, Date, Intl, URL, URLSearchParams, window, console,
    localStorage:{getItem:k => storage.get(k) ?? null, setItem:(k, v) => storage.set(k, v)},
    document:{getElementById(){ return null; }, hidden:false}, navigator:{onLine:online},
    setInterval(){ return 1; }, clearInterval(){}, setTimeout(){ return 1; }, clearTimeout(){}});
  script.runInContext(context);
  const app = new context.__Component();
  return {app, storage, calls, vals:() => app.renderVals()};
}
const USER = {id:'test-user', email:'user@example.com'};

test('first open shows the login screen instead of the app', () => {
  const {app, vals} = open();
  assert.equal(vals().loginOn, true); assert.equal(vals().appOn, false);
  app.applyUser(null);
  assert.equal(vals().loginOn, true);
});

test('guest choice opens the app and is remembered in this browser', () => {
  const {app, vals, storage} = open();
  app.applyUser(null); vals().loginGuest();
  assert.equal(vals().appOn, true); assert.equal(vals().hubPill, 'Guest · Sign in');
  const again = open({saved:Object.fromEntries(storage)});
  again.app.applyUser(null);
  assert.equal(again.vals().appOn, true);
});

test('a saved session does not flash the login screen; an expired one shows it', () => {
  const {app, vals} = open({saved:{setu_auth:'{}'}});
  assert.equal(vals().appOn, true);
  app.applyUser(null);
  assert.equal(vals().loginOn, true);
});

test('Google sign-in uses the existing method once and reports failures', async () => {
  const good = open(); await good.vals().loginGoogle(); await good.vals().loginGoogle();
  assert.equal(good.calls.google, 1); assert.equal(good.vals().loginBusy, true);
  const bad = open({signIn:async () => ({error:new Error('x')})}); await bad.vals().loginGoogle();
  assert.equal(bad.vals().loginBusy, false); assert.match(bad.vals().loginErr, /couldn’t start/);
  const offline = open({online:false}); await offline.vals().loginGoogle();
  assert.equal(offline.calls.google, 0); assert.match(offline.vals().loginErr, /offline/);
});

test('returning from Google: progress, cancelled, and unfinished', () => {
  const back = open({href:'https://setu.test/#access_token=fake'});
  assert.equal(back.vals().loginLabel, 'Signing you in…');
  back.app.applyUser(null);
  assert.equal(back.vals().loginBusy, false); assert.match(back.vals().loginErr, /didn’t finish/);
  assert.deepEqual(back.calls.replaced, [], 'the token is left for supabase-js to read');
  const cancelled = open({href:'https://setu.test/?error=access_denied&keep=1#error=access_denied'});
  assert.match(cancelled.vals().loginErr, /cancelled/);
  assert.deepEqual(cancelled.calls.replaced, ['/?keep=1']);
});

test('the header chip opens the account menu and never signs out by itself', async () => {
  const {app, vals, calls} = open({saved:{setu_guest:'true'}});
  app.applyUser(USER); app.setState({cloud:true});
  assert.equal(vals().hubPill, '● Signed in'); vals().hubClick();
  assert.equal(calls.out, 0); assert.equal(vals().menuOpen, true); assert.equal(vals().accountSub, USER.email);
  await vals().accountGo();
  assert.equal(calls.out, 1);
});

test('signing out returns to login and clears the account places from memory', () => {
  const {app, vals, storage} = open({saved:{setu_guest:'true'}});
  app.applyUser(USER);
  assert.equal(storage.get('setu_guest'), 'false');
  app.setState({hubs:[{id:'h'}], spots:[{id:'s'}], outings:[{id:'o'}], foodSugg:[{id:'f'}], screen:'plan'});
  app.applyUser(null);
  assert.equal(app.state.screen, 'home');
  for (const key of ['hubs', 'spots', 'outings', 'foodSugg', 'friends', 'stays']) assert.equal(app.state[key].length, 0, key);
  assert.equal(vals().loginOn, true);
});

test('a failed sign-out keeps the session and says so', async () => {
  const {app, vals} = open({signOut:async () => ({error:new Error('offline')})});
  app.applyUser(USER); await vals().accountGo();
  assert.equal(app.state.user, USER); assert.match(vals().accountSub, /Couldn’t sign out/);
});

test('a guest can open login and go back', () => {
  const {app, vals} = open({saved:{setu_guest:'true'}});
  app.applyUser(null); vals().hubClick();
  assert.equal(vals().loginOn, true); assert.equal(vals().loginGuestLabel, 'Keep using as guest');
  vals().loginGuest(); assert.equal(vals().appOn, true);
});
