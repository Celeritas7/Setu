/* Shared header (N4): shows whether this browser is signed in and sends account actions to the app's one login screen.
 * It only looks at the saved session; the app (index.html) checks and refreshes it. */
(function () {
  'use strict';
  const chip = document.querySelector('.setu-header .sh-account');
  if (!chip) return;
  const signedIn = () => { try { const s = JSON.parse(localStorage.getItem('setu_auth')); return !!(s && s.refresh_token && s.user); } catch (_) { return false; } };
  function show() {
    const on = signedIn();
    chip.textContent = on ? 'Account' : 'Sign in';
    chip.href = on ? 'index.html#account' : 'index.html#login';
    chip.classList.toggle('in', on);
  }
  // After signing in, the app returns here.
  chip.addEventListener('click', () => { try { if (!signedIn()) sessionStorage.setItem('setu.return', location.pathname.split('/').pop()); } catch (_) {} });
  window.addEventListener('storage', event => { if (!event.key || event.key === 'setu_auth') show(); });
  window.addEventListener('pageshow', show);
  show();
})();
