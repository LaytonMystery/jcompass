/**
 * SENTINEL JOURNALIST'S COMPASS - AUTH GUARD v2.2
 * Fixes redirect loop by reading BOTH sessionStorage and localStorage,
 * honouring CONFIG.LOGIN_PAGE, and delegating verification to JC.Session.
 */
(function () {
  'use strict';

  const CONFIG = (window.JC && window.JC.CONFIG) || {
    SESSION_KEY: 'jcompass_session',
    LOGIN_PAGE:  'login.html',
  };
  const SESSION_KEY = CONFIG.SESSION_KEY;
  const LOGIN_PAGE  = CONFIG.LOGIN_PAGE || 'login.html';

  const path = window.location.pathname;
  const isLoginPage = path.includes('/login'); // matches /login and /login.html
  if (isLoginPage) {
    console.log('[auth-guard] On login page. Guard suspended.');
    return;
  }

  /* Read from sessionStorage first (Remember Me = off), then localStorage. */
  function readSession() {
    try {
      const s = sessionStorage.getItem(SESSION_KEY);
      if (s) return JSON.parse(s);
    } catch (_) {}
    try {
      const l = localStorage.getItem(SESSION_KEY);
      if (l) return JSON.parse(l);
    } catch (_) {}
    return null;
  }

  const session = readSession();
  const token   = session && session.token;

  if (!token) {
    console.log('[auth-guard] No token found. Redirecting to', LOGIN_PAGE);
    window.location.replace(LOGIN_PAGE);
    return;
  }

  /* Delegate real verification to the shared Session API when available.
     Never log the user out on transient/network errors. */
  if (window.JC && window.JC.Session && typeof window.JC.Session.verify === 'function') {
    window.JC.Session.verify()
      .then((s) => {
        if (!s) {
          console.warn('[auth-guard] Session invalid. Redirecting to login.');
          window.location.replace(LOGIN_PAGE);
        } else {
          console.log('[auth-guard] Session valid.');
        }
      })
      .catch((err) => {
        console.warn('[auth-guard] Verify error — allowing offline:', err && err.message);
      });
  }
})();