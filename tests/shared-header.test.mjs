import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

// Phase N4: one header, one back rule and one sign-in state on every page.
const read = p => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const bundle = p => JSON.parse(read(p).match(/<script type="__bundler\/template">([\s\S]*?)<\/script>/)[1]);
const BACK = {'trip-library.html':'#plan', 'trip-session.html':'#plan', 'prompt-library.html':'', 'research-import.html':''};

test('every separate page has the shared header, with Back to where the page lives', () => {
  for (const [page, hash] of Object.entries(BACK)) {
    const html = read(page);
    assert.equal(html.split('<header').length - 1, 1, page);
    assert.match(html, new RegExp(`<header class="setu-header">.*class="sh-back" href="index\\.html${hash}">← ${hash ? 'My Plan' : 'Home'}<.*class="sh-logo" href="index\\.html">SETU<.*class="sh-account"`), page);
    assert.ok(html.includes('css/setu-header.css') && html.includes('js/setu-header.js'), page);
    const csp = html.match(/Content-Security-Policy" content="([^"]+)/)?.[1];
    if (csp) assert.match(csp, /font-src 'self'/, page);
  }
  const planner = bundle('Setu.dc.html');
  assert.ok(planner.includes('← My Plan</a>') && planner.includes('href="index.html#plan"'));
  assert.ok(!/signOut\(\)|signInGoogle\(\)/.test(planner), 'the planner uses the app login screen and never signs out in one tap');
});

test('the shared header only reads the saved session and sends sign-in to the one login screen', () => {
  const run = saved => {
    const listeners = {}, session = new Map(), classes = new Set(), chip = {addEventListener:(n, f) => { listeners[n] = f; }, classList:{toggle:(c, on) => on ? classes.add(c) : classes.delete(c)}};
    vm.runInNewContext(read('js/setu-header.js'), {document:{querySelector:() => chip}, window:{addEventListener(){}}, location:{pathname:'/Setu/trip-session.html'},
      localStorage:{getItem:() => saved}, sessionStorage:{setItem:(k, v) => session.set(k, v)}});
    listeners.click(); return {chip, classes, session};
  };
  const on = run(JSON.stringify({refresh_token:'r', user:{id:'u'}}));
  assert.equal(on.chip.textContent, 'Account'); assert.equal(on.chip.href, 'index.html#account'); assert.ok(on.classes.has('in')); assert.equal(on.session.size, 0);
  for (const saved of [null, '{}', 'broken']) {
    const off = run(saved); assert.equal(off.chip.textContent, 'Sign in'); assert.equal(off.chip.href, 'index.html#login'); assert.equal(off.session.get('setu.return'), 'trip-session.html');
  }
});

const script = new vm.Script(`${bundle('index.html').match(/<script type="text\/x-dc" data-dc-script="">([\s\S]*?)<\/script>/)[1]}\n;globalThis.__Component = Component;`);
function open(hash, {local = {}, session = {}} = {}) {
  const L = new Map(Object.entries(local)), S = new Map(Object.entries(session)), store = m => ({getItem:k => m.get(k) ?? null, setItem:(k, v) => m.set(k, v), removeItem:k => m.delete(k)});
  class DCLogic { setState(patch) { this.state = {...this.state, ...(typeof patch === 'function' ? patch(this.state) : patch)}; } }
  const location = {href:'https://setu.test/index.html' + hash, hash, pathname:'/index.html', search:''}, replaced = [];
  const context = vm.createContext({DCLogic, Date, Intl, URL, URLSearchParams, console, navigator:{}, localStorage:store(L), sessionStorage:store(S),
    window:{location, history:{replaceState:(a, b, u) => replaced.push(u)}, scrollTo(){}, addEventListener(){}, removeEventListener(){}},
    document:{getElementById(){ return null; }, hidden:false}, setInterval(){ return 1; }, clearInterval(){}, setTimeout(){ return 1; }, clearTimeout(){}});
  script.runInContext(context);
  const app = new context.__Component(); app.openFromLink();
  return {app, vals:() => app.renderVals(), location, replaced, S};
}

test('links from other pages open the right tab, the account menu or the login screen', () => {
  const guest = {local:{setu_guest:'true'}}, user = {local:{setu_auth:'{}'}};
  for (const [hash, screen] of [['#plan', 'plan'], ['#eat', 'food'], ['#explore', 'explore'], ['', 'home'], ['#nonsense', 'home']]) assert.equal(open(hash, guest).app.state.screen, screen, hash);
  assert.deepEqual(open('#plan', guest).replaced, ['/index.html']);
  assert.equal(open('#account', user).vals().menuOpen, true);
  assert.equal(open('#account', guest).vals().loginOn, true);
  const login = open('#login', guest); login.app.applyUser(null); assert.equal(login.vals().loginOn, true);
  assert.deepEqual(open('#access_token=x', guest).replaced, [], 'the Google return is left alone');
});

test('sign-in and guest both return to the page they were started from, and only to a Setu page', () => {
  const from = page => ({local:{setu_guest:'true'}, session:{'setu.return':page}});
  const a = open('#login', from('Setu.dc.html')); a.app.applyUser({id:'u'}); assert.equal(a.location.href, 'Setu.dc.html'); assert.equal(a.S.size, 0);
  const b = open('#login', from('trip-session.html')); b.app.loginGuest(); assert.equal(b.location.href, 'trip-session.html');
  const c = open('#login', from('https://evil.example/')); c.app.applyUser({id:'u'}); assert.match(c.location.href, /^https:\/\/setu\.test/);
  const d = open('', {local:{setu_auth:'{}'}, session:{'setu.return':'trip-session.html'}}); d.app.applyUser({id:'u'}); assert.match(d.location.href, /^https:\/\/setu\.test/, 'a normal visit never jumps away');
});

test('the offline page and its worker agree on the version', () => {
  const version = p => read(p).match(/const VERSION = '([^']+)'/)[1];
  assert.equal(version('js/research-offline.js'), version('research-import-sw.js'));
});

test('the planner shows a sign-in that loads late, without starting to save trips', () => {
  const planner = bundle('Setu.dc.html');
  assert.match(planner, /const seeAccount = [^\n]*accountUser/); assert.match(planner, /setInterval\(\(\) => \{ if \(seeAccount\(\)/);
  assert.equal(planner.split('this.cloudStart()').length - 1, 2, 'only the original hook and its retry start saving');
});
